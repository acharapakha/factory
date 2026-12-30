import { spawn } from "node:child_process";
import { createHash, hash, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, readlink, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { join, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import lifecycle from "../environment.machine.json" with { type: "json" };
import { Refusal, source } from "./build-source.ts";
import { factoryLayer } from "./factory-layer.ts";
import { isolatedModes } from "./health.ts";
import { digest } from "./profile.ts";
import { record } from "./transport.ts";

export interface EnvironmentBuild {
  base: string;
  repository: string;
  cache: string;
  choice: { image?: string; dockerfile?: string; devcontainer?: string; instructions?: string };
  network: { name: string; env: Record<(typeof proxies)[number] | "NO_PROXY", string> };
  signal?: AbortSignal;
  host?: { PATH?: string; DOCKER_HOST?: string };
}
export type EnvironmentResult = { image: string; notes: string[] } | { sentence: string; lines: string[] };
export type DockerCommand = (
  args: string[],
  env: Record<string, string>,
  signal: AbortSignal,
  input?: string,
) => Promise<{ code: number; output: string }>;
function missing(e: unknown) {
  if (!(e instanceof Error && "code" in e && e.code === "ENOENT")) throw e;
  return "";
}
export async function findDevcontainer(repository: string): Promise<string | undefined> {
  const root = await realpath(repository);
  for (const path of [".devcontainer/devcontainer.json", ".devcontainer.json"]) {
    const file = await realpath(join(root, path)).catch(missing);
    if (file.startsWith(root + sep) && (await stat(file)).isFile()) return path;
  }
}

async function content(dir: string, signal: AbortSignal): Promise<string> {
  const tree = createHash("sha256");
  for (const name of (await readdir(dir)).sort()) {
    signal.throwIfAborted();
    const path = join(dir, name);
    const info = await lstat(path);
    const value = info.isDirectory()
      ? await content(path, signal)
      : info.isSymbolicLink()
        ? await readlink(path)
        : hash("sha256", await readFile(path, { signal }));
    tree.update(JSON.stringify([name, info.mode, value]));
  }
  return tree.digest("hex");
}
const pinned = /^[\w][\w./:-]*@sha256:[a-f0-9]{64}$/;

function localRegistry(parent: string) {
  const [registry, path] = parent.split("/", 2);
  if (!registry || !path) return false;
  const host = registry.replace(/:\d+$/, "");
  return (
    host.startsWith("[") ||
    isIPv4(host) ||
    /^localhost$|\.(local|internal|localhost)$/i.test(host) ||
    (host !== registry && !host.includes("."))
  );
}

const proxies = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"] as const;
function first(output: string) {
  const rows: unknown = JSON.parse(output);
  if (!Array.isArray(rows) || rows.length !== 1 || !record(rows[0]))
    throw new Refusal("Check Docker's inspection response.");
  return rows[0];
}
function buildOptions(network: EnvironmentBuild["network"], net: Record<string, unknown>) {
  const options = net.Options;
  if (
    net.Driver !== "bridge" ||
    net.Internal !== true ||
    !record(options) ||
    Object.keys(isolatedModes).some((k) => (net.EnableIPv6 !== false || k.endsWith("4")) && options[k] !== "isolated")
  )
    throw new Refusal("Supply an isolated internal build network.");
  const peers = record(net.Containers) ? Object.values(net.Containers) : [];
  const address = network.env?.HTTPS_PROXY;
  if (
    !URL.canParse(address) ||
    !record(peers[0]) ||
    peers.length !== 1 ||
    String(peers[0].IPv4Address).split("/")[0] !== new URL(address).hostname ||
    proxies.some((k) => network.env[k] !== address) ||
    typeof network.env.NO_PROXY !== "string"
  )
    throw new Refusal("Supply the proxy variables for the only peer on the build network.");
  return [
    "--network",
    network.name,
    "--force-rm",
    "--no-cache",
    ...[...proxies, "NO_PROXY" as const].flatMap((k) => ["--build-arg", `${k}=${network.env[k]}`]),
  ];
}
type Phase = "cached" | "building" | "checking" | "ready" | "failed";
function transition(phase: Phase, event: "reuse" | "miss" | "built" | "verified" | "fail"): Phase {
  const to = lifecycle.transitions.find((t) => t.from === phase && t.event === event)?.to;
  if (to === "building" || to === "checking" || to === "ready" || to === "failed") return to;
  throw new Error(`${phase} does not accept ${event}`);
}

export async function buildEnvironment(
  input: EnvironmentBuild,
  docker: DockerCommand = cli,
): Promise<EnvironmentResult> {
  const { signal: cancel, ...request } = input;
  const snapshot = structuredClone(request);
  const { base, cache, choice, network } = snapshot;
  const notes: string[] = [];
  const signal = AbortSignal.any([AbortSignal.timeout(900000), ...(cancel ? [cancel] : [])]);
  let lines: string[] = [];
  let temp: string | undefined;
  let phase: Phase = "cached";
  const ready = (image: string, event: "reuse" | "verified") => {
    phase = transition(phase, event);
    return { image, notes };
  };
  try {
    signal.throwIfAborted();
    if (!pinned.test(base)) throw new Refusal("Pin the factory base by repository digest.");
    const selected = [choice.dockerfile, choice.devcontainer, choice.image].filter((x) => x !== undefined);
    if (selected.length > 1) throw new Refusal("Choose at most one image, Dockerfile or devcontainer.");
    if (!selected.length && !choice.instructions?.trim()) return ready(base, "reuse");
    const { text, context, flags, parents } = await source(snapshot, notes);
    const layer = (project: string) => factoryLayer(base, project, choice.instructions);
    const key = digest([base, choice, text, flags, await content(context, signal), layer("project")]);
    await mkdir(cache, { recursive: true });
    const entry = join(await realpath(cache), key);
    if (entry.startsWith(context + sep)) throw new Refusal("Keep the cache outside the exported repository.");
    // One writer per digest, even when two host processes miss together.
    while (!temp) {
      signal.throwIfAborted();
      try {
        await mkdir(`${entry}.lock`, { mode: 0o700 });
        temp = `${entry}.lock`;
      } catch (e) {
        if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
        const held = await stat(`${entry}.lock`).catch(() => undefined);
        if (held && Date.now() - held.mtimeMs > 900000)
          throw new Refusal("Check for a stopped builder and clear its stale cache lock.");
        await pause(100, undefined, { signal });
      }
    }
    const socket = snapshot.host?.DOCKER_HOST ?? "unix:///var/run/docker.sock";
    if (!/^unix:\/\/\/[^/?#\s][^?#\s]*$/.test(socket)) throw new Refusal("Choose a local Docker socket.");
    const env = {
      PATH: snapshot.host?.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      DOCKER_HOST: socket,
      DOCKER_BUILDKIT: "0",
      DOCKER_CONFIG: temp,
    };
    async function run(args: string[], file?: string) {
      const { code, output: raw } = await docker(args, env, signal, file);
      const output = stripVTControlCharacters(raw);
      if (args[0] === "build") {
        const proxy = network.env.HTTPS_PROXY;
        lines = output
          .replaceAll(proxy, "[proxy]")
          .replaceAll(new URL(proxy).username || proxy, "[proxy]")
          .trimEnd()
          .split("\n")
          .slice(-20);
      }
      signal.throwIfAborted();
      if (code && args[0] === "build") {
        if (output.includes("factory-uid-conflict\n"))
          throw new Refusal("Free uid 10001 and the sandbox user name in your image.");
        const tool = /^factory-missing-(\w+)/m.exec(output)?.[1];
        if (tool)
          throw new Refusal(`Add a working ${tool === "node" ? "node (22 or later)" : tool} to the image PATH.`);
        if (/\/bin\/sh["'\s:].{0,80}(not found|no such file)/i.test(output))
          throw new Refusal("Add a working /bin/sh to your image.");
        if (/requires BuildKit|RUN\s+(--mount|<<)|heredoc/i.test(`${output}\n${file}`))
          throw new Refusal("Replace BuildKit-only syntax with classic Dockerfile instructions.");
        throw new Refusal(
          "Check the Dockerfile, allow the host in the project's allowedHosts and use https package sources.",
        );
      }
      if (code)
        throw new Refusal(
          args[0] === "network" ? "Supply an existing isolated Docker network." : "Check Docker and retry the build.",
        );
      return output;
    }

    const saved = await readFile(entry, "utf8").catch(missing);
    const inspect = (name: string) => ["image", "inspect", name];
    if (pinned.test(saved)) {
      const hit = await docker(inspect(saved), env, signal);
      if (!hit.code) {
        const refs = first(hit.output).RepoDigests;
        if (Array.isArray(refs) && refs.includes(saved)) return ready(saved, "reuse");
      }
    }
    if (!network?.name || !/^\w[\w.-]*$/.test(network.name)) throw new Refusal("Supply an isolated build network.");
    const options = buildOptions(network, first(await run(["network", "inspect", network.name])));
    for (const parent of parents) {
      let reply = await docker(inspect(parent), env, signal);
      if (reply.code) {
        if (localRegistry(parent)) throw new Refusal("Pull this base image yourself before building.");
        await run(["pull", parent]);
        reply = await docker(inspect(parent), env, signal);
      }
      const config = reply.code ? null : first(reply.output).Config;
      if (!record(config) || (Array.isArray(config.OnBuild) && config.OnBuild.length))
        throw new Refusal("Use a local parent image without ONBUILD instructions.");
    }
    const id = randomUUID();
    const project = `factory-project:${id}`;
    const result = `factory-environment-${id}`;
    const build = (tag: string, file: string, extra: string[] = []) =>
      run(["build", ...options, ...extra, "-t", tag, "-f", "-", context], file);
    phase = transition(phase, "miss");
    const remove = async (tag: string) => {
      const reply = await docker(["image", "rm", tag], env, AbortSignal.timeout(10000)).catch(() => ({ code: 1 }));
      if (reply.code) (phase === "ready" ? notes : lines).push(`Remove leftover build tag ${tag}.`);
    };
    await build(project, text, flags);
    try {
      await build(result, layer(project));
      phase = transition(phase, "built");
      const metadata = first(await run(inspect(result)));
      if (!record(metadata.Config) || metadata.Config.Volumes)
        throw new Refusal("Choose an image without VOLUME mounts.");
      const image: unknown = Array.isArray(metadata.RepoDigests) ? metadata.RepoDigests[0] : undefined;
      if (typeof image !== "string" || !pinned.test(image))
        throw new Refusal("Turn on Docker’s containerd image store and rebuild to get a repository digest.");
      const path = join(temp, "digest");
      await writeFile(path, image);
      await rename(path, entry);
      return ready(image, "verified");
    } finally {
      if (phase === "checking") await remove(result);
      await remove(project);
    }
  } catch (error) {
    phase = transition(phase, "fail");
    return {
      sentence: signal.aborted
        ? "Build cancelled or timed out, retry when ready."
        : error instanceof Refusal
          ? error.message
          : "Check the repository export and cache directory.",
      lines,
    };
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}

const cli: DockerCommand = (args, env, signal, input) =>
  new Promise((resolve, reject) => {
    const child = spawn("docker", args, { env, signal });
    let output = "";
    const append = (data: Buffer) => {
      output = (output + data.toString()).slice(-262144);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", () => {
      if (!signal.aborted) reject(new Refusal("Check the Docker CLI and its executable path."));
    });
    child.once("close", (code) => resolve({ code: code ?? 1, output }));
    child.stdin.on("error", (e) => {
      if (!("code" in e) || e.code !== "EPIPE") reject(e);
    });
    child.stdin.end(input);
  });
