// What the suites against a real Docker Engine share: a runtime with its own instance name and data
// folder, the daemon itself for what the port does not offer, and the removal of that instance's objects.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type DockerRuntimeOptions,
  dockerRuntime,
  type EngineRequest,
  type EngineResponse,
  httpTransport,
} from "@acharapakha/factory-connectors/container-docker";
import type {
  ContainerRuntime,
  ContainerScope,
  SandboxCreateSpec,
  SandboxProfileClass,
} from "@acharapakha/factory-ports/container-runtime";
import type { ExpectedMount } from "@acharapakha/factory-ports/container-runtime/conformance";

const profileDir = resolve(import.meta.dirname, "../../../../images/sandbox-base");
export const socketPath =
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const localImage = (name: SandboxProfileClass) => ({ tag: `${name}:local` });

export async function daemon(method: EngineRequest["method"], path: string, body?: unknown): Promise<unknown> {
  const reply = await httpTransport({ socketPath, method, path, ...(body !== undefined && { body }) });
  const chunks: Uint8Array[] = [];
  for await (const chunk of reply.body) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  assert.ok(reply.statusCode < 300, `${method} ${path.split("?")[0]} answered ${reply.statusCode}`);
  return path.includes("/logs") || !text ? text : JSON.parse(text);
}
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
export function idOf(value: unknown): string {
  assert.ok(isRecord(value) && typeof value.Id === "string");
  return value.Id;
}
export async function listed(path: string, label: string): Promise<string[]> {
  const query = `filters=${encodeURIComponent(JSON.stringify({ label: [label] }))}`;
  const items = await daemon("GET", `${path}${query}`);
  assert.ok(Array.isArray(items));
  return items.map(idOf);
}

/** The daemon's reply about a container, with its HostConfig changed on the way. */
export async function withHostConfig(reply: EngineResponse, change: object): Promise<EngineResponse> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of reply.body) chunks.push(chunk);
  const seen: unknown = JSON.parse(Buffer.concat(chunks).toString());
  assert.ok(isRecord(seen) && isRecord(seen.HostConfig));
  Object.assign(seen.HostConfig, change);
  return {
    ...reply,
    body: (async function* () {
      yield Buffer.from(JSON.stringify(seen));
    })(),
  };
}

/** Runs every step, even after one failed, so one leftover never hides or keeps another. */
export async function attempt(steps: readonly (() => unknown)[]) {
  const errors: unknown[] = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "cleanup is incomplete");
}

/** Removes every container and then every network with this label, also one whose create reply was lost. */
export async function removeLabelled(label: string) {
  const remove = (list: string, path: (id: string) => string) => async () =>
    attempt((await listed(list, label)).map((id) => () => daemon("DELETE", path(id))));
  await attempt([
    remove("/containers/json?all=true&", (id) => `/containers/${id}?force=1&v=1`),
    remove("/networks?", (id) => `/networks/${id}`),
  ]);
}

// The host prepares each directory before a create: owner only, plus the sandbox user on Linux.
export function provision(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (process.platform !== "linux") return;
  const acl = `u:10001:rwX,d:u:10001:rwX,d:u:${process.getuid?.()}:rwX,d:g::---,d:o::---`;
  execFileSync("setfacl", ["-m", acl, path]);
}

export type SandboxScope = Extract<ContainerScope, { kind: "sandbox" }>;

export async function docker(options: Partial<DockerRuntimeOptions> = {}) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "factory-conformance-")));
  const instanceId = `conformance-${randomUUID()}`;
  const mounts = (scope: SandboxScope, workspace: SandboxCreateSpec["workspace"]): ExpectedMount[] => {
    const project = join(dataRoot, "projects", scope.projectId);
    const home = join(project, "runs", scope.runId, "home", scope.assignmentId);
    return [
      ...(workspace === "none"
        ? []
        : [
            {
              source: join(project, "runs", scope.runId, "workspace"),
              target: "/workspace",
              readOnly: workspace === "read_only_clone",
            },
          ]),
      { source: home, target: "/home/sandbox", readOnly: false },
    ];
  };
  const made = dockerRuntime({
    socketPath,
    profileDir,
    dataRoot,
    instanceId,
    imagePolicy: {
      mode: "local_dev",
      localTrustedImages: {
        "sandbox-base": localImage("sandbox-base"),
        "sandbox-agy": localImage("sandbox-agy"),
        "sandbox-claude": localImage("sandbox-claude"),
        "sandbox-codex": localImage("sandbox-codex"),
      },
    },
    ...options,
  });
  assert.ok(made.ok);
  const real = made.value;
  const runtime: ContainerRuntime = {
    ...real,
    async createSandbox(spec) {
      for (const { source } of mounts(spec.scope, spec.workspace)) provision(source);
      // A small limit makes the memory kill quick and spares a shared machine.
      return real.createSandbox({ limits: { memoryBytes: 256 * 1024 * 1024 }, ...spec });
    },
    // The base image's default command is a shell, which ends at once without a terminal.
    createResource: (spec) => real.createResource({ command: serve(""), ...spec }),
  };
  const dispose = () =>
    attempt([
      () => removeLabelled(`factory.instance=${instanceId}`),
      () => rmSync(dataRoot, { recursive: true, force: true }),
    ]);
  return { runtime, dataRoot, mounts, dispose };
}

export const node = (script: string, ...args: string[]) => ["node", "-e", script, ...args];
export const serve = (marker: string) =>
  node("process.on('SIGTERM',()=>process.exit(0));console.log(process.argv[1]);setInterval(()=>{},1e6)", marker);
