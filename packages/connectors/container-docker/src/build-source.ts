import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import type { EnvironmentBuild } from "./environment.ts";
import { record } from "./transport.ts";
export class Refusal extends Error {}

function jsonc(text: string) {
  const clean = text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\//g, (v) => (v.startsWith("/") ? " " : v));
  try {
    const data: unknown = JSON.parse(clean.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (v) => (v === "," ? "" : v)));
    if (record(data)) return data;
  } catch {}
  throw new Refusal("Fix the JSON in the chosen devcontainer file.");
}

function fields(data: Record<string, unknown>, allowed: string[], notes?: string[]) {
  for (const key of Object.keys(data)) {
    if (allowed.includes(key)) continue;
    if (notes && /^(initialize|onCreate|updateContent|postCreate|postStart|postAttach)Command$/.test(key))
      notes.push(`The factory skips ${key}.`);
    else throw new Refusal(`Remove unsupported devcontainer field ${key}.`);
  }
}

const reference = /^(?:\[[\da-f:]+\](?::\d+)?\/)?\w[\w./:@-]*$/i;

export async function source({ repository, choice, base }: EnvironmentBuild, notes: string[]) {
  const root = await realpath(repository);
  let dir = root;
  async function inside(path: unknown) {
    const error = new Refusal("Choose an existing file or context inside the exported repository.");
    if (typeof path !== "string" || !path || isAbsolute(path)) throw error;
    const resolved = await realpath(resolve(dir, path)).catch(() => {
      throw error;
    });
    if (resolved !== root && !resolved.startsWith(root + sep)) throw error;
    return resolved;
  }
  let { image, dockerfile }: Record<string, unknown> = choice;
  const flags: string[] = [];
  let context = root;
  if (choice.devcontainer !== undefined) {
    const path = await inside(choice.devcontainer);
    dir = dirname(path);
    const data = jsonc(await readFile(path, "utf8"));
    fields(data, ["name", "customizations", "image", "build", "dockerFile", "context"], notes);
    image = data.image;
    const build = data.build === undefined ? {} : data.build;
    if (!record(build)) throw new Refusal("Use a devcontainer build object.");
    fields(build, ["dockerfile", "context", "args", "target"]);
    dockerfile = build.dockerfile ?? data.dockerFile;
    if (
      (image === undefined) === (dockerfile === undefined) ||
      (image !== undefined && (data.build !== undefined || data.context !== undefined)) ||
      (build.dockerfile !== undefined && data.dockerFile !== undefined) ||
      (data.context !== undefined && build.context !== undefined)
    )
      throw new Refusal("Choose one devcontainer image or Dockerfile and a single context.");
    if (dockerfile !== undefined) context = await inside(build.context ?? data.context ?? ".");
    if (build.target !== undefined) {
      if (typeof build.target !== "string" || !build.target) throw new Refusal("Name a Dockerfile target.");
      flags.push("--target", build.target);
    }
    if (build.args !== undefined) {
      if (!record(build.args)) throw new Refusal("Supply build.args as a map.");
      for (const [name, value] of Object.entries(build.args)) {
        if (!/^\w+$/.test(name) || /proxy$/i.test(name) || typeof value !== "string" || value.includes("${"))
          throw new Refusal("Use literal string build arguments and leave proxy settings to the factory.");
        flags.push("--build-arg", `${name}=${value}`);
      }
    }
  }
  if (image !== undefined && (typeof image !== "string" || !reference.test(image)))
    throw new Refusal("Choose a valid Docker image reference.");
  const text = dockerfile !== undefined ? await readFile(await inside(dockerfile), "utf8") : `FROM ${image ?? base}`;
  const ignore = await lstat(resolve(context, ".dockerignore")).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (ignore?.isSymbolicLink()) throw new Refusal("Keep .dockerignore inside the context as a regular file.");
  // ADD and external image references are fetched by the daemon, outside the RUN network.
  const raw = `${text}\nUSER 0:0\n${choice.instructions ?? ""}`;
  if (/^\s*#\s*escape\s*=/im.test(raw)) throw new Refusal("Use the default Dockerfile escape character.");
  if (/\\\\[ \t]*\r?$/m.test(raw))
    throw new Refusal("Avoid ambiguous double backslashes at the end of Dockerfile lines.");
  const parents = new Set([base]);
  const projectFile = check(text, parents);
  const instructions = check(choice.instructions ?? "", parents);
  return { context, text, flags, parents, projectFile, instructions };
}

function check(file: string, parents: Set<string>) {
  const stages = new Set(["scratch"]);
  // Keep the original text outside external FROM instructions, including continued RUN lines.
  const rows: (string | ((ids: Map<string, string>) => string))[] = [];
  let continued = "";
  let start = 0;
  for (const row of file.split("\n")) {
    rows.push(row);
    if (/^\s*(#|$)/.test(row)) continue;
    if (!continued) start = rows.length - 1;
    const line = continued + row;
    if (/\\[ \t]*\r?$/.test(row)) {
      continued = line.replace(/\\[ \t]*\r?$/, "");
      continue;
    }
    continued = "";
    if (/^\s*(ADD|ONBUILD)\s/i.test(line)) throw new Refusal("Replace ADD or ONBUILD with COPY or an explicit RUN.");
    if (/^\s*from\s/i.test(line)) {
      const match = /^\s*from\s+(\S+)(?:\s+as\s+([\w.-]+))?\s*$/i.exec(line);
      if (!match?.[1] || !reference.test(match[1]))
        throw new Refusal("Use a literal FROM image so the factory can check it before building.");
      if (!stages.has(match[1].toLowerCase())) {
        const parent = match[1];
        parents.add(parent);
        rows.length = start;
        rows.push((ids) => line.replace(/^(\s*from\s+)\S+/i, `$1${ids.get(parent)}`));
      }
      if (match[2]) stages.add(match[2].toLowerCase());
    }
    if (/^\s*copy\s/i.test(line)) {
      for (const flag of line.trim().split(/\s+/).slice(1)) {
        if (!flag.startsWith("--")) break;
        const from = /^--from=([\w.-]+)$/.exec(flag)?.[1];
        if (!/^--chown=[\w.:-]+$/.test(flag) && !stages.has(from?.toLowerCase() ?? ""))
          throw new Refusal("Use COPY with only --chown or --from naming a build stage.");
      }
    }
    if (/^\s*VOLUME\s/i.test(line)) throw new Refusal("Remove VOLUME from the Dockerfile.");
    if (/^\s*ARG\s+.*\b(https?|no|all|ftp)_proxy\b/i.test(line))
      throw new Refusal("Remove the proxy ARG declaration so Docker omits it from history.");
  }
  if (continued) throw new Refusal("Finish the last Dockerfile instruction.");
  return (ids: Map<string, string>) => rows.map((row) => (typeof row === "string" ? row : row(ids))).join("\n");
}
