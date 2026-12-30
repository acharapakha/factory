import { spawn } from "node:child_process";
import { createHash, hash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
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
const step = /^Step \d+\/\d+ : .+/;
const noImage = /^(?:Error(?: response from daemon)?: )?No such image(?::|$)/im;
function first(output: string) {
  try {
    const rows: unknown = JSON.parse(output);
    if (Array.isArray(rows) && rows.length === 1 && record(rows[0])) return rows[0];
  } catch {}
  throw new Refusal("Check Docker's inspection response.");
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
  let dockerConfig: string | undefined;
  let lock: string | undefined;
  let phase: Phase = "cached";
  const ready = (image: string, event: "reuse" | "verified") => {
    signal.throwIfAborted();
    phase = transition(phase, event);
    return { image, notes };
  };
  try {
    signal.throwIfAborted();
    if (!pinned.test(base)) throw new Refusal("Pin the factory base by repository digest.");
    const selected = [choice.dockerfile, choice.devcontainer, choice.image].filter((x) => x !== undefined);
    if (selected.length > 1) throw new Refusal("Choose at most one image, Dockerfile or devcontainer.");
    if (!selected.length && !choice.instructions?.trim()) return ready(base, "reuse");
    const { text, context, flags, parents, projectFile, instructions } = await source(snapshot, notes);
    await mkdir(cache, { recursive: true });
    const dir = await realpath(cache);
    if (dir === context || dir.startsWith(context + sep))
      throw new Refusal("Keep the cache outside the exported repository.");
    dockerConfig = await mkdtemp(join(dir, "docker-"));
    const socket = snapshot.host?.DOCKER_HOST ?? "unix:///var/run/docker.sock";
    if (!/^unix:\/\/\/[^/?#\s][^?#\s]*$/.test(socket)) throw new Refusal("Choose a local Docker socket.");
    const env = {
      PATH: snapshot.host?.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      DOCKER_HOST: socket,
      DOCKER_BUILDKIT: "0",
      DOCKER_CONFIG: dockerConfig,
    };
    function diagnostics(output: string, failedBuild = false) {
      const proxy = network?.env?.HTTPS_PROXY;
      const username = proxy && URL.parse(proxy)?.username;
      if (proxy) output = output.replaceAll(proxy, "[proxy]");
      if (username) output = output.replaceAll(username, "[proxy]");
      const rows = output.trimEnd().split("\n");
      const tail = rows.slice(-20);
      const instruction = failedBuild && rows.findLast((line) => step.test(line));
      if (instruction && !tail.includes(instruction)) tail.unshift(instruction);
      return tail;
    }
    async function run(args: string[], file?: string) {
      const { code, output: raw } = await docker(args, env, signal, file);
      const output = stripVTControlCharacters(raw);
      if (code && (args[0] === "build" || args[0] === "pull")) lines = diagnostics(output, args[0] === "build");
      signal.throwIfAborted();
      if (code && args[0] === "pull") throw new Refusal(`Docker could not pull ${args[1]}.`);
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
          "Check the Dockerfile and its package sources. With listed internet, only allowedHosts are reachable, over https.",
        );
      }
      if (code) throw new Refusal("Supply an existing isolated Docker network.");
      return output;
    }

    async function inspect(name: string) {
      const { code, output } = await docker(["image", "inspect", name], env, signal);
      signal.throwIfAborted();
      if (!code) return first(output);
      if (noImage.test(output)) return undefined;
      lines = diagnostics(stripVTControlCharacters(output));
      throw new Refusal(`Docker could not inspect ${name}.`);
    }
    let checkedOptions: string[] | undefined;
    async function networkOptions() {
      if (checkedOptions) return checkedOptions;
      if (!network?.name || !/^\w[\w.-]*$/.test(network.name)) throw new Refusal("Supply an isolated build network.");
      checkedOptions = buildOptions(network, first(await run(["network", "inspect", network.name])));
      return checkedOptions;
    }
    const ids = new Map<string, string>();
    for (const parent of parents) {
      let metadata = await inspect(parent);
      if (!metadata) {
        if (localRegistry(parent)) throw new Refusal("Pull this base image yourself before building.");
        await networkOptions();
        await run(["pull", parent]);
        metadata = await inspect(parent);
      }
      if (typeof metadata?.Id !== "string" || !/^sha256:[a-f0-9]{64}$/.test(metadata.Id))
        throw new Refusal(`Check Docker's image ID for ${parent}.`);
      const config = metadata.Config;
      if (!record(config) || (Array.isArray(config.OnBuild) && config.OnBuild.length))
        throw new Refusal("Use a local parent image without ONBUILD instructions.");
      ids.set(parent, metadata.Id);
    }
    const extra = instructions(ids);
    const layer = (project: string) => factoryLayer(ids.get(base) ?? base, project, extra);
    const key = digest([base, choice, text, flags, [...ids], await content(context, signal), layer("project")]);
    const entry = join(dir, key);
    // One writer per digest, even when two host processes miss together.
    while (!lock) {
      signal.throwIfAborted();
      try {
        await mkdir(`${entry}.lock`, { mode: 0o700 });
        lock = `${entry}.lock`;
      } catch (e) {
        if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
        const held = await stat(`${entry}.lock`).catch(() => undefined);
        if (held && Date.now() - held.mtimeMs > 900000)
          throw new Refusal("Check for a stopped builder and clear its stale cache lock.");
        await pause(100, undefined, { signal });
      }
    }
    const saved = await readFile(entry, "utf8").catch(missing);
    if (pinned.test(saved)) {
      const hit = await inspect(saved);
      if (hit) {
        if (!Array.isArray(hit.RepoDigests) || !hit.RepoDigests.includes(saved))
          throw new Refusal("Check Docker's inspection of the cached repository digest.");
        return ready(saved, "reuse");
      }
    }
    const options = await networkOptions();
    const id = randomUUID();
    const project = `factory-project:${id}`;
    const result = `factory-environment-${id}`;
    const build = (tag: string, file: string, extra: string[] = []) =>
      run(["build", ...options, ...extra, "-t", tag, "-f", "-", context], file);
    phase = transition(phase, "miss");
    const remove = async (tag: string) => {
      const reply = await docker(["image", "rm", tag], env, AbortSignal.timeout(10000)).catch(() => ({
        code: 1,
        output: "",
      }));
      if (reply.code && !noImage.test(reply.output))
        (phase === "ready" ? notes : lines).push(`Remove leftover build tag ${tag}.`);
    };
    let resultStarted = false;
    try {
      await build(project, projectFile(ids), flags);
      resultStarted = true;
      await build(result, layer(project));
      phase = transition(phase, "built");
      const metadata = await inspect(result);
      if (!metadata) throw new Refusal("Check Docker for the built image.");
      if (!record(metadata.Config) || metadata.Config.Volumes)
        throw new Refusal("Choose an image without VOLUME mounts.");
      const image: unknown = Array.isArray(metadata.RepoDigests) ? metadata.RepoDigests[0] : undefined;
      if (typeof image !== "string" || !pinned.test(image))
        throw new Refusal("Turn on Docker’s containerd image store and rebuild to get a repository digest.");
      const path = join(lock, "digest");
      await writeFile(path, image);
      signal.throwIfAborted();
      await rename(path, entry);
      return ready(image, "verified");
    } finally {
      if (resultStarted && phase !== "ready") await remove(result);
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
    for (const path of [lock, dockerConfig]) {
      if (path)
        await rm(path, { recursive: true, force: true }).catch(() => {
          const kind = path === lock ? "cache lock" : "Docker configuration";
          (phase === "ready" ? notes : lines).push(`Remove leftover ${kind} at ${path}.`);
        });
    }
  }
}

const cli: DockerCommand = (args, env, signal, input) =>
  new Promise((resolve, reject) => {
    const child = spawn("docker", args, { env, signal });
    let output = "";
    let lastStep = "";
    const append = (data: Buffer) => {
      output += data.toString();
      const overflow = output.length - 262144;
      if (overflow <= 0) return;
      // Remember the instruction even when a noisy RUN fills the entire output buffer.
      if (args[0] === "build") {
        const lost = output.slice(0, overflow + 4096).split("\n");
        let offset = 0;
        for (const line of lost) {
          if (offset >= overflow) break;
          if (step.test(line)) lastStep = line.slice(0, 4096);
          offset += line.length + 1;
        }
      }
      output = output.slice(overflow);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", () => {
      if (!signal.aborted) reject(new Refusal("Check the Docker CLI and its executable path."));
    });
    child.once("close", (code) => resolve({ code: code ?? 1, output: lastStep ? `${lastStep}\n${output}` : output }));
    child.stdin.on("error", (e) => {
      if (!("code" in e) || e.code !== "EPIPE") reject(e);
    });
    child.stdin.end(input);
  });
