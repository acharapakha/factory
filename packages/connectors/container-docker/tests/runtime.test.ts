import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  type DockerRuntimeOptions,
  dockerRuntime,
  type EngineRequest,
  reproductionReporter,
  runReproduction,
} from "@acharapakha/factory-connectors/container-docker";
import type {
  ContainerRuntime,
  ContainerRuntimeResult,
  ExecSpec,
  ManagedItem,
  OutputScanner,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
function json(value: unknown): Json {
  if (!isJson(value)) expect.unreachable();
  return value;
}
function value<T>(result: ContainerRuntimeResult<T>): T {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}
function error(result: ContainerRuntimeResult<unknown>) {
  if (result.ok) expect.unreachable("expected failure");
  return result.error;
}

const imageId = `sha256:${"b".repeat(64)}`;
const imageEnv = ["PATH=/usr/bin", "LANG=C"];
const profileDir = resolve(import.meta.dirname, "../../../../images/sandbox-base");
const scope = { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" } as const;
const netScope = { kind: "sandbox-network", projectId: "p", runId: "r" } as const;
const proxyContainerId = "f".repeat(64);
const env = (container: Json) => {
  const { Env } = json(container.Config);
  if (!Array.isArray(Env)) expect.unreachable();
  return Env;
};
const labelsOf = (item: Json | undefined) => json(item?.Labels ?? json(item?.Config).Labels);
const clean: OutputScanner = { overlapBytes: 4, scan: () => ({ kind: "clean" }) };

function frame(text: string) {
  const header = Buffer.alloc(8);
  header[0] = 1;
  header.writeUInt32BE(Buffer.byteLength(text), 4);
  return Buffer.concat([header, Buffer.from(text)]);
}

/** A daemon in memory. It echoes what it was sent, as the real one does, and `on` replaces one answer. */
class Daemon {
  readonly calls: string[] = [];
  readonly containers = new Map<string, Json>();
  readonly networks = new Map<string, Json>();
  readonly on = new Map<string, (request: EngineRequest) => [status: number, body?: unknown]>();
  info: Json = { ID: "engine", SecurityOptions: ["name=seccomp"] };
  /** Holds an answer back. */
  delay: (call: string) => Promise<void> | undefined = () => undefined;
  /** Changes what a container inspection reports. */
  tamper: (container: Json) => void = () => {};
  /** The exit code and output of an exec. The readiness check runs as an exec too. */
  exec: (cmd: unknown[]) => { code?: number; output?: AsyncIterable<Uint8Array>; running?: boolean; seen?: Json } =
    () => ({});
  readonly #execs = new Map<string, { cmd: unknown[]; container: string }>();
  readonly #probes = new Set<string>();
  #next = 1;

  readonly transport = async (request: EngineRequest) => {
    const { method, path } = request;
    this.calls.push(`${method} ${path}`);
    const known = [...this.on].find(([prefix]) => `${method} ${path}`.startsWith(prefix));
    await this.delay(`${method} ${path}`);
    const [statusCode, body] = known ? known[1](request) : this.#answer(request);
    const stream = isJson(body) && Symbol.asyncIterator in body;
    return {
      statusCode,
      body: stream
        ? (body as unknown as AsyncIterable<Uint8Array>)
        : (async function* () {
            yield Buffer.from(JSON.stringify(body ?? null));
          })(),
    };
  };

  #answer({ method, path, body }: EngineRequest): [number, unknown?] {
    const [route = "", query = ""] = path.split("?");
    const [, kind, key = "", action] = route.split("/");
    if (kind === "version") return [200, { Version: "28.0.0", ApiVersion: "1.48" }];
    if (kind === "info") return [200, this.info];
    if (kind === "images") return [200, { Id: imageId, Os: "linux", Architecture: "arm64", Config: { Env: imageEnv } }];
    if (kind === "exec") {
      const { cmd = [], container } = this.#execs.get(key) ?? {};
      const run = this.exec(cmd);
      if (action === "start") return [101, run.output ?? (async function* () {})()];
      const ended = { Running: run.running ?? false, ExitCode: run.running ? null : (run.code ?? 0) };
      return [200, { ID: key, ContainerID: container, Pid: 9, ...ended, ...run.seen }];
    }
    const store = kind === "networks" ? this.networks : this.containers;
    if (key === "create") {
      const request = json(body);
      const name = `${kind === "networks" ? "" : "/"}${request.Name ?? new URLSearchParams(query).get("name")}`;
      if ([...store.values()].some((item) => item.Name === name)) return [409, {}];
      const Id = (this.#next++).toString(16).padStart(64, "0");
      if (name.includes("factory-probe-")) this.#probes.add(Id).add(name);
      if (kind === "networks") {
        store.set(Id, { ...request, Id, IPAM: { Config: [{}] }, Containers: {} });
        return [201, { Id }];
      }
      const { HostConfig, Image, NetworkingConfig: _net, ...Config } = request;
      const { Mounts, NetworkMode } = json(HostConfig);
      if (!(Array.isArray(Mounts) && typeof NetworkMode === "string")) expect.unreachable();
      const net = String(this.networks.get(NetworkMode)?.Name);
      store.set(Id, {
        Id,
        Name: name,
        Image: imageId,
        Config: { ...Config, Image, Env: [...(Array.isArray(Config.Env) ? Config.Env : []), ...imageEnv] },
        HostConfig: { ...json(HostConfig), CapAdd: null, IpcMode: "private", RestartPolicy: { Name: "no" } },
        Mounts: Mounts.map((m) => ({ Type: m.Type, Source: m.Source, Destination: m.Target, RW: !m.ReadOnly })),
        NetworkSettings: { Networks: { [net]: { NetworkID: "", IPAddress: "" } } },
        State: { Status: "created", Running: false, OOMKilled: false, Error: "", ExitCode: 0 },
        AppArmorProfile: "",
      });
      return [201, { Id }];
    }
    if (key === "json" || (kind === "networks" && !key))
      return [
        200,
        [...store.values()].map((item) => ({
          ...item,
          Labels: item.Labels ?? json(item.Config).Labels,
          Names: [item.Name],
        })),
      ];
    const item = store.get(key) ?? [...store.values()].find((one) => String(one.Name).replace("/", "") === key);
    if (!item) return [404];
    if (method === "DELETE") {
      store.delete(String(item.Id));
      return [204];
    }
    if (method === "GET") {
      const copy = structuredClone(item);
      if (kind === "containers") this.tamper(copy);
      return [200, copy];
    }
    const state = json(item.State ?? {});
    if (action === "start" && kind === "containers") {
      Object.assign(state, { Status: "running", Running: true });
      const [endpoint] = Object.values(json(json(item.NetworkSettings).Networks));
      Object.assign(json(endpoint), { NetworkID: json(item.HostConfig).NetworkMode });
    }
    if (action === "stop" || action === "kill")
      Object.assign(state, { Status: "exited", Running: false, ExitCode: 137 });
    if (action === "exec") {
      const Id = (this.#next++).toString(16).padStart(64, "e");
      const { Cmd } = json(body);
      if (!Array.isArray(Cmd)) expect.unreachable();
      this.#execs.set(Id, { cmd: Cmd, container: String(item.Id) });
      return [201, { Id }];
    }
    return [action === "wait" || action === "connect" || action === "disconnect" ? 200 : 204];
  }

  /** Everything deleted, except the probes of the health check. */
  removed = () =>
    this.calls.filter((call) => call.startsWith("DELETE") && !this.#probes.has(call.split(/[/?]/)[2] ?? ""));
  did = (prefix: string) => this.calls.some((call) => call.startsWith(prefix));
}

function setup(extra: Partial<DockerRuntimeOptions> = {}, ownLimits = false) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "runtime-")));
  registerTestCleanup(() => rmSync(dataRoot, { recursive: true, force: true }));
  const project = join(dataRoot, "projects/p");
  const home = join(project, "runs/r/home/a");
  for (const dir of [home, join(project, "runs/r/workspace")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const daemon = new Daemon();
  const options: DockerRuntimeOptions = {
    dataRoot,
    profileDir,
    instanceId: "local",
    socketPath: "/test.sock",
    proxyContainerId,
    ...(!ownLimits && { keeperReadyTimeoutMs: 200 }),
    imagePolicy: {
      mode: "local_dev",
      localTrustedImages: {
        "sandbox-base": { tag: "base" },
      },
    },
    fs: { isSocket: async () => true },
    transport: daemon.transport,
    ...extra,
  };
  const make = () => value(dockerRuntime(options));
  const runtime = make();
  return { daemon, runtime, make, home };
}

async function sandbox(runtime: ContainerRuntime, change: Partial<SandboxCreateSpec> = {}) {
  const net = value(await runtime.createNetwork({ operationId: "net", scope: netScope }));
  const spec: SandboxCreateSpec = {
    operationId: "box",
    scope,
    provider: "agy",
    profileClass: "sandbox-base",
    image: "base",
    workspace: "isolated_clone",
    networkId: net.id,
    env: { FACTORY_RUN_TOKEN: "canary-value" },
    outputScanner: clean,
  };
  Object.assign(spec, change);
  return { net, spec, box: await runtime.createSandbox(spec) };
}
async function running() {
  const all = setup();
  const { net, box } = await sandbox(all.runtime);
  const { id } = value(box);
  value(await all.runtime.start(id, scope));
  all.daemon.calls.length = 0;
  return { ...all, net, id };
}
async function resource() {
  const all = setup();
  const owner = { kind: "resource", projectId: "p", resourceId: "db" } as const;
  const net = value(
    await all.runtime.createNetwork({ operationId: "net", scope: { kind: "resource-network", projectId: "p" } }),
  );
  const limits = { pids: 9, memoryBytes: 1e8, cpus: 1, shmBytes: 1e6 };
  const { id } = value(
    await all.runtime.createResource({ operationId: "db", scope: owner, image: "db", networkId: net.id, limits }),
  );
  return { ...all, net, id, owner };
}

function stopClock() {
  jest.useFakeTimers();
  spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
    const deadline = new AbortController();
    setTimeout(() => deadline.abort(new DOMException("late", "TimeoutError")), ms);
    return deadline.signal;
  });
}

/** Every call that matches is answered after this time, on a clock that moves only then. */
function slow(daemon: Daemon, calls: RegExp, afterMs: number) {
  const held: string[] = [];
  daemon.delay = (call) => {
    if (!calls.test(call)) return undefined;
    held.push(call.replace(/[0-9a-f]{64}/, "id").replace(/\?.*/, ""));
    const answer = new Promise<void>((resolve) => setTimeout(resolve, afterMs));
    queueMicrotask(() => jest.advanceTimersByTime(afterMs));
    return answer;
  };
  return held;
}

async function* forever(signal: AbortSignal) {
  yield frame("out");
  await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("closed"))));
}

const reproduction = {
  scope,
  image: "base",
  path: "sample.test.mjs",
  clean: async () => true,
  timeoutMs: 10_000,
  signal: undefined,
};

describe("runtime", () => {
  afterEach(() => {
    mock.restore();
    jest.useRealTimers();
  });

  // Why: the daemon answers 201 to settings it ignores or fills in, so each one must be caught by reading it back.
  for (const [what, change] of [
    ["Env", (c) => Object.assign(json(c.Config), { Env: imageEnv })],
    ["Env (added)", (c) => Object.assign(json(c.Config), { Env: [...env(c), "NODE_OPTIONS=--require=/x"] })],
    ["Env (repeated)", (c) => Object.assign(json(c.Config), { Env: [...env(c), "LANG=other"] })],
    ["HostConfig.RestartPolicy", (c) => Object.assign(json(c.HostConfig), { RestartPolicy: { Name: "always" } })],
    ["HostConfig.PortBindings", (c) => Object.assign(json(c.HostConfig), { PortBindings: { "1/tcp": [{}] } })],
    ["Networks (another)", (c) => Object.assign(json(c.NetworkSettings), { Networks: { other: { NetworkID: "" } } })],
    ["Networks (none)", (c) => Object.assign(json(c.NetworkSettings), { Networks: {} })],
    ["User", (c) => Object.assign(json(c.Config), { User: "0" })],
    ["Image", (c) => Object.assign(c, { Image: `sha256:${"0".repeat(64)}` })],
    ["HostConfig.CapAdd", (c) => Object.assign(json(c.HostConfig), { CapAdd: ["SYS_ADMIN"] })],
    ["HostConfig.SecurityOpt", (c) => Object.assign(json(c.HostConfig), { SecurityOpt: ["seccomp={}"] })],
    ["HostConfig.MaskedPaths", (c) => Object.assign(json(c.HostConfig), { MaskedPaths: null })],
    ["HostConfig.Tmpfs", (c) => Object.assign(json(c.HostConfig), { Tmpfs: { "/tmp": "rw,exec" } })],
    ["HostConfig.LogConfig", (c) => Object.assign(json(c.HostConfig), { LogConfig: { Type: "json-file" } })],
    ["HostConfig.Binds", (c) => Object.assign(json(c.HostConfig), { Binds: ["/:/host"] })],
    ["HostConfig.Init", (c) => Object.assign(json(c.HostConfig), { Init: true })],
    ["HostConfig.PidMode", (c) => Object.assign(json(c.HostConfig), { PidMode: "host" })],
    ["HostConfig.IpcMode", (c) => Object.assign(json(c.HostConfig), { IpcMode: "host" })],
    ["Mounts", (c) => Object.assign(c, { Mounts: [] })],
    ["Networks", (c) => Object.assign(json(c.NetworkSettings), { Networks: { bridge: { NetworkID: "bridge" } } })],
  ] satisfies [string, (container: Json) => void][]) {
    const [field] = what.split(" ");
    it(`a container whose ${what} differs from the request is removed`, async () => {
      const { daemon, runtime } = setup();
      daemon.tamper = change;
      const failed = error((await sandbox(runtime)).box);
      if (failed.kind !== "readback_mismatch") expect.unreachable();
      if (failed.field !== field) expect.unreachable();
      if (daemon.containers.size !== 0) expect.unreachable();
    });
  }

  // Why: the daemon's answer can name an object of another owner. Deleting it would destroy their work.
  for (const [what, change] of [
    ["project", (c) => Object.assign(labelsOf(c), { "factory.project_id": "other" })],
    ["operation", (c) => Object.assign(labelsOf(c), { "factory.operation_id": "other" })],
    ["name", (c) => Object.assign(c, { Name: "other" })],
    ["ID", (c) => Object.assign(c, { Id: "d".repeat(64) })],
  ] satisfies [string, (item: Json) => void][]) {
    it(`a created object that reads back with another ${what} is refused and left alone`, async () => {
      const { daemon, runtime } = setup();
      daemon.tamper = change;
      if (error((await sandbox(runtime)).box).kind !== "policy_violation") expect.unreachable();
      daemon.on.set("GET /networks/", ({ path }) => {
        const net = structuredClone(json(daemon.networks.get(path.slice("/networks/".length))));
        change(net);
        return [200, net];
      });
      const second = { ...netScope, runId: "second" };
      if (error(await runtime.createNetwork({ operationId: "net", scope: second })).kind !== "policy_violation")
        expect.unreachable();
      expect(daemon.removed()).toStrictEqual([]);
    });
  }

  // Why: the digests are compared at the create, and the host writes the folder. A later change must not start.
  it("a skill changed after the create stops the start", async () => {
    const { daemon, runtime, home } = setup();
    const skill = join(home, "../../skills/review");
    mkdirSync(skill, { recursive: true, mode: 0o700 });
    const sha = (text: string) => createHash("sha256").update(text).digest("hex");
    const digest = `sha256:${sha(`${sha("one")} - SKILL.md\n`)}`;
    writeFileSync(join(skill, "SKILL.md"), "one", { mode: 0o444 });
    const { id } = value((await sandbox(runtime, { skills: [{ skillId: "review", digest }] })).box);
    rmSync(join(skill, "SKILL.md"));
    writeFileSync(join(skill, "SKILL.md"), "two", { mode: 0o444 });
    const refused = error(await runtime.start(id, scope));
    if (!(refused.kind === "policy_violation" && refused.rule === "skills")) expect.unreachable();
    if (daemon.did(`POST /containers/${id}/start`)) expect.unreachable();
  });

  // Why: a run whose container can't be prepared fails for good, and a busy machine can take longer than any read does.
  it("creating and starting may take 15 seconds, reading may not", async () => {
    const { daemon, runtime } = setup({}, true);
    stopClock();
    const held = slow(daemon, /^POST \/(networks|containers)\/.*(create|start)/, 15_000);
    const { id } = value((await sandbox(runtime)).box);
    value(await runtime.start(id, scope));
    for (const call of ["POST /networks/create", "POST /containers/create", "POST /containers/id/start"])
      if (!held.includes(call)) expect.unreachable(call);
    slow(daemon, /^GET \/containers/, 15_000);
    expect(error(await runtime.inspect(id, scope))).toStrictEqual({
      kind: "timeout",
      operation: "inspectContainer",
      timeoutMs: 10_000,
    });
  });

  // Why: a sandbox that never gets ready must not hold the run, and a slow one must not fail it.
  for (const [seconds, ready] of [
    [29, true],
    [31, false],
  ] as const)
    it(`a sandbox that needs ${seconds} seconds to become ready ${ready ? "starts" : "is refused"}`, async () => {
      const { daemon, runtime } = setup({}, true);
      stopClock();
      const { id } = value((await sandbox(runtime)).box);
      const held = slow(daemon, /^POST \/exec\//, seconds * 1000);
      const started = await runtime.start(id, scope);
      expect(held).toStrictEqual(["POST /exec/id/start"]);
      if (ready) value(started);
      else if (error(started).kind !== "start_failed") expect.unreachable();
    });

  // Why: an ID alone must not reach another owner's object, whatever its own labels say.
  it("a complete object of another scope is refused", async () => {
    const { daemon, runtime, net, id } = await running();
    const other = { ...scope, assignmentId: "b" };
    if (error(await runtime.inspect(id, other)).kind !== "policy_violation") expect.unreachable();
    if (error(await runtime.remove(id, other, { force: true })).kind !== "policy_violation") expect.unreachable();
    if (error(await runtime.removeNetwork(net.id, { ...netScope, runId: "b" })).kind !== "policy_violation")
      expect.unreachable();
    expect(daemon.removed()).toStrictEqual([]);
  });

  // Why: scope labels are easy to copy. Only the full set together with the derived name shows who made it.
  for (const [what, change] of [
    ["another name", (c) => Object.assign(c, { Name: "other" })],
    ["no operation", (c) => delete labelsOf(c)["factory.operation_id"]],
    ["no digest", (c) => delete labelsOf(c)["factory.spec_digest"]],
  ] satisfies [string, (item: Json) => void][]) {
    it(`an object with the right scope but ${what} is not ours`, async () => {
      const { daemon, runtime, net, id } = await running();
      for (const item of [daemon.containers.get(id), daemon.networks.get(net.id)]) change(json(item));
      const results = [
        await runtime.inspect(id, scope),
        await runtime.stop(id, scope),
        await runtime.remove(id, scope, { force: true }),
        await runtime.inspectNetwork(net.id, netScope),
        await runtime.removeNetwork(net.id, netScope, { force: true }),
      ];
      expect(new Set(results.map((result) => error(result).kind))).toStrictEqual(new Set(["policy_violation"]));
      expect(value(await runtime.listManaged())).toStrictEqual({ containers: [], networks: [] });
      if (!(!daemon.did("DELETE") && !daemon.did("POST"))) expect.unreachable();
    });
  }

  // Why: a network that only echoes its options still lets the sandbox reach the host.
  it("a sandbox network with a gateway is deleted, not returned", async () => {
    const { daemon, runtime } = setup();
    daemon.on.set("GET /networks/", ({ path }) => {
      const net = json(daemon.networks.get(path.slice("/networks/".length)));
      return [200, { ...net, IPAM: { Config: [{ Gateway: "172.18.0.1" }] } }];
    });
    if (error(await runtime.createNetwork({ operationId: "net", scope: netScope })).kind !== "unsupported")
      expect.unreachable();
    if (daemon.networks.size !== 0) expect.unreachable();
  });

  // Why: a start answered with 204 proves nothing about the restrictions that actually apply.
  for (const [reason, kind, arrange] of [
    [
      "another AppArmor profile",
      "readback_mismatch",
      (d) => {
        d.info = { ID: "engine", SecurityOptions: ["name=seccomp", "name=apparmor"] };
        d.tamper = (c) => Object.assign(c, { AppArmorProfile: "unconfined" });
      },
    ],
    [
      "no seccomp filter on PID 1",
      "readback_mismatch",
      (d) => {
        d.exec = () => ({ code: 70 });
      },
    ],
    [
      "a mount it cannot write",
      "readback_mismatch",
      (d) => {
        d.exec = () => ({ code: 71 });
      },
    ],
    [
      "a keeper that is never ready",
      "start_failed",
      (d) => {
        d.exec = () => ({ code: 1 });
      },
    ],
    [
      "a changed mount",
      "readback_mismatch",
      (d) => {
        d.tamper = (c) => {
          if (json(c.State).Running) c.Mounts = [];
        };
      },
    ],
  ] satisfies [string, string, (daemon: Daemon) => void][]) {
    it(`a sandbox with ${reason} is stopped and can never run an exec`, async () => {
      const { daemon, runtime } = setup();
      const { id } = value((await sandbox(runtime)).box);
      arrange(daemon);
      if (error(await runtime.start(id, scope)).kind !== kind) expect.unreachable();
      if (!daemon.did(`POST /containers/${id}/stop`)) expect.unreachable();
      Object.assign(json(daemon.containers.get(id)?.State), { Status: "running", Running: true });
      if (error(await runtime.exec(id, scope, { argv: ["agent"] })).kind !== "policy_violation") expect.unreachable();
    });
  }

  // Why: networks and published ports only take effect at start, so the check before it cannot see them.
  for (const [what, change] of [
    ["Networks", (c) => Object.assign(json(c.NetworkSettings), { Networks: {} })],
    [
      "Networks",
      (c) => Object.assign(json(Object.values(json(json(c.NetworkSettings).Networks))[0]), { NetworkID: "" }),
    ],
    [
      "Ports",
      (c) => Object.assign(json(c.NetworkSettings), { Ports: { "1/tcp": [{ HostIp: "127.0.0.1", HostPort: "1" }] } }),
    ],
  ] satisfies [string, (container: Json) => void][]) {
    it(`a sandbox that starts with other ${what} is stopped`, async () => {
      const { daemon, runtime } = setup();
      const { id } = value((await sandbox(runtime)).box);
      daemon.tamper = (c) => {
        if (json(c.State).Running) change(c);
      };
      expect(error(await runtime.start(id, scope))).toStrictEqual({ kind: "readback_mismatch", id, field: what });
      if (!daemon.did(`POST /containers/${id}/stop`)) expect.unreachable();
    });
  }

  // Why: the daemon resolves a bind mount at start, so a directory opened up since create must stop it.
  it("a home exposed after create is refused before the container starts", async () => {
    const { daemon, runtime, home } = setup();
    const { id } = value((await sandbox(runtime)).box);
    chmodSync(home, 0o755);
    if (error(await runtime.start(id, scope)).kind !== "policy_violation") expect.unreachable();
    if (daemon.did(`POST /containers/${id}/start`)) expect.unreachable();
  });

  // Why: only the instance that made the request knows what to compare, and labels alone prove no restriction.
  it("another connector instance can stop and remove a container but not start it or run anything", async () => {
    const { runtime, make } = setup();
    const { id } = value((await sandbox(runtime)).box);
    const restarted = make();
    if (error(await restarted.start(id, scope)).kind !== "policy_violation") expect.unreachable();
    value(await runtime.start(id, scope));
    if (error(await restarted.exec(id, scope, { argv: ["agent"] })).kind !== "policy_violation") expect.unreachable();
    value(await restarted.stop(id, scope));
    value(await restarted.remove(id, scope));
  });

  // Why: names and short IDs are valid to the daemon but can point at another container later.
  it("only a full ID reaches the daemon", async () => {
    const { daemon, runtime } = setup();
    for (const id of ["name", "a".repeat(12), "../networks/x"]) {
      if (error(await runtime.remove(id, scope, { force: true })).kind !== "invalid_spec") expect.unreachable();
      if (error(await runtime.removeNetwork(id, netScope, { force: true })).kind !== "invalid_spec")
        expect.unreachable();
    }
    expect(daemon.calls).toStrictEqual([]);
  });

  // Why: a caller that skips the type checker must not match a label that is missing.
  it("an incomplete scope owns nothing", async () => {
    const { daemon, runtime, id } = await running();
    const partial = { ...scope, assignmentId: undefined } as unknown as typeof scope;
    if (error(await runtime.remove(id, partial, { force: true })).kind !== "invalid_spec") expect.unreachable();
    expect(daemon.calls).toStrictEqual([]);
  });

  // Why: a create whose reply was lost has not been read back yet, so reconciliation must do it.
  it("reconciling a lost create removes a container that does not match", async () => {
    const { daemon, runtime } = setup();
    daemon.on.set("GET /containers/0", () => [500, {}]);
    if (error((await sandbox(runtime)).box).kind !== "io") expect.unreachable();
    if (daemon.containers.size !== 1) expect.unreachable();
    daemon.on.clear();
    daemon.tamper = (c) => Object.assign(json(c.HostConfig), { Privileged: true });
    if (error(await runtime.reconcileContainer("box", scope)).kind !== "readback_mismatch") expect.unreachable();
    expect<unknown>(daemon.containers.size).toBe(0);
  });

  it("a container whose create reply was lost can be recovered and started", async () => {
    const { daemon, runtime } = setup();
    daemon.on.set("POST /containers/create", (request) => {
      daemon.on.clear();
      void daemon.transport(request);
      throw new Error("connection reset");
    });
    if (error((await sandbox(runtime)).box).kind !== "unavailable") expect.unreachable();
    const found = value(await runtime.reconcileContainer("box", scope));
    if (!found) expect.unreachable();
    value(await runtime.start(found.id, scope));
  });

  // Why: a second request under the same operation must neither pass for the first nor get its container removed.
  for (const lost of [true, false]) {
    it(`after a restart, a changed request whose create ${lost ? "was lost" : "conflicted"} does not match`, async () => {
      const { daemon, runtime, make } = setup();
      const { spec, box } = await sandbox(runtime);
      const { id } = value(box);
      const restarted = make();
      // Nobody has said what the container should be, so its own digest proves nothing.
      if (error(await restarted.reconcileContainer("box", scope)).kind !== "conflict") expect.unreachable();
      if (lost)
        daemon.on.set("POST /containers/create", () => {
          throw new Error("connection reset");
        });
      const retried = error(await restarted.createSandbox({ ...spec, limits: { pids: 5 } }));
      expect(retried.kind).toBe(lost ? "unavailable" : "conflict");
      if (error(await restarted.reconcileContainer("box", scope)).kind !== "conflict") expect.unreachable();
      if ((await restarted.createSandbox(spec)).ok !== false) expect.unreachable();
      if (value(await restarted.reconcileContainer("box", scope))?.id !== id) expect.unreachable();
      value(await restarted.start(id, scope));
      expect(daemon.removed()).toStrictEqual([]);
    });
  }

  // Why: a container that already ran may hold work, and only its owner can decide to lose it.
  it("reconciling never removes a container that has started", async () => {
    const { daemon, runtime, make } = setup();
    const { spec, box } = await sandbox(runtime);
    value(await runtime.start(value(box).id, scope));
    const restarted = make();
    daemon.tamper = (c) => Object.assign(json(c.HostConfig), { Privileged: true });
    await restarted.createSandbox(spec);
    if (error(await restarted.reconcileContainer("box", scope)).kind !== "readback_mismatch") expect.unreachable();
    if (daemon.containers.size !== 1) expect.unreachable();
  });

  // Why: another process can start the container between the inspection and the removal. Without force the
  // engine refuses to remove it then.
  it("a mismatched container that starts meanwhile survives reconciliation", async () => {
    const { daemon, runtime, make } = setup();
    const { spec, box } = await sandbox(runtime);
    const { id } = value(box);
    const other = make();
    await other.createSandbox(spec);
    daemon.tamper = (c) => Object.assign(json(c.HostConfig), { Privileged: true });
    daemon.on.set(`DELETE /containers/${id}`, ({ path }) => {
      if (!path.includes("force")) return [409, {}];
      daemon.containers.delete(id);
      return [204];
    });
    if ((await other.reconcileContainer("box", scope)).ok !== false) expect.unreachable();
    if (!daemon.containers.has(id)) expect.unreachable();
  });

  // Why: the daemon's text can quote a request or a process, in any form and long after the request is forgotten.
  it("no text from the daemon and no foreign label reaches a caller", async () => {
    const { daemon, runtime, make } = setup();
    const said = () => [500, { message: "bad DB_PASSWORD=pass12" }] satisfies [number, Json];
    daemon.on.set("POST /containers/create", said);
    const { spec, box } = await sandbox(runtime);
    daemon.on.clear();
    const { id } = value(await runtime.createSandbox(spec));
    daemon.on.set(`POST /containers/${id}/start`, said);
    const start = await runtime.start(id, scope);
    daemon.on.clear();
    const item = json(daemon.containers.get(id));
    Object.assign(labelsOf(item), { note: "pass12", "factory.note": "pass12" });
    Object.assign(json(item.State), { Error: "pass12" });
    const restarted = make();
    const inspected = await restarted.inspect(id, scope);
    if (!value(inspected).exit.error) expect.unreachable();
    const listed = await restarted.listManaged();
    if (value(listed).containers.length !== 1) expect.unreachable();
    expect(JSON.stringify([box, start, inspected, listed])).not.toMatch(/pass12/);
  });

  // Why: the daemon rejects a repeated attach or detach, but the caller's request is already met.
  it("repeated attach and detach succeed only when the inspection agrees", async () => {
    const { daemon, runtime, net, id } = await running();
    const target = { role: "managed", containerId: id, scope } as const;
    daemon.on.set(`POST /networks/${net.id}/`, ({ path }) => [path.endsWith("/connect") ? 403 : 500, {}]);
    value(await runtime.connectNetwork(net.id, netScope, target));
    if (error(await runtime.disconnectNetwork(net.id, netScope, target)).kind !== "io") expect.unreachable();
    daemon.tamper = (c) => Object.assign(json(c.NetworkSettings), { Networks: {} });
    value(await runtime.disconnectNetwork(net.id, netScope, target));
    if (error(await runtime.connectNetwork(net.id, netScope, target)).kind !== "io") expect.unreachable();
  });

  // Why: forcing a network away must not cut off a container this connector does not own.
  it("a forced network removal leaves a foreign container attached", async () => {
    const { daemon, runtime, net } = await running();
    daemon.on.set("GET /containers/json", () => [200, [{ Id: "c".repeat(64), Labels: {} }]]);
    if (error(await runtime.removeNetwork(net.id, netScope, { force: true })).kind !== "network_in_use")
      expect.unreachable();
    if (!(!daemon.did("DELETE") && !daemon.did("POST"))) expect.unreachable();
  });

  // Why: the engine's network filter leaves out containers that never started, and deleting their network
  // would keep them from ever starting.
  it("a forced network removal finds a foreign container that never started", async () => {
    const { daemon, runtime } = setup();
    const net = value(await runtime.createNetwork({ operationId: "net", scope: netScope }));
    const foreign = {
      Id: "c".repeat(64),
      Name: "/foreign",
      Labels: {},
      NetworkSettings: { Networks: { [net.name]: { NetworkID: "" } } },
    };
    // Answer each filter as the engine does.
    daemon.on.set("GET /containers/json", ({ path }) => [
      200,
      JSON.stringify(json(JSON.parse(new URLSearchParams(path.split("?")[1]).get("filters") ?? "{}")).status) ===
      '["created"]'
        ? [foreign]
        : [],
    ]);
    if (error(await runtime.removeNetwork(net.id, netScope, { force: true })).kind !== "network_in_use")
      expect.unreachable();
    if (daemon.did("DELETE")) expect.unreachable();
  });

  // Why: a network can be an orphan in the control state while one of its containers was just kept.
  it("reaping keeps a network whose container was kept", async () => {
    const { daemon, runtime, net, id } = await running();
    const report = value(
      await runtime.reapOrphans({
        snapshotTakenAtMs: Number.MAX_SAFE_INTEGER - 1,
        activeIds: new Set([id]),
        confirmOrphan: async () => "orphan",
      }),
    );
    expect(report.removedNetworks).toStrictEqual([]);
    expect(report.failed).toStrictEqual([{ id: net.id, error: { kind: "network_in_use", id: net.id } }]);
    if (daemon.did("POST")) expect.unreachable();
  });

  // Why: age unknown is not age zero, and an owner can change while the control state is being asked.
  it("reaping skips an unknown age and rechecks the owner after confirmation", async () => {
    const { daemon, runtime, id } = await running();
    const labels = json(json(daemon.containers.get(id)?.Config).Labels);
    const created = labels["factory.created_at_ms"];
    delete labels["factory.created_at_ms"];
    const reap = (confirmOrphan: (item: ManagedItem) => Promise<"orphan">) =>
      runtime.reapOrphans({
        snapshotTakenAtMs: Date.now() + 1000,
        activeIds: new Set(),
        filter: { kind: "sandbox" },
        confirmOrphan,
      });
    expect(value(await reap(async () => "orphan")).skippedNewer).toStrictEqual([id]);
    labels["factory.created_at_ms"] = created;
    for (const key of ["factory.instance", "factory.operation_id", "factory.spec_digest"]) {
      const before = labels[key];
      const report = value(
        await reap(async () => {
          labels[key] = "e".repeat(64);
          return "orphan";
        }),
      );
      expect(report.failed[0]?.error.kind, key).toBe("policy_violation");
      if (!daemon.containers.has(id)) expect.unreachable();
      labels[key] = before;
    }
  });

  // Why: the daemon can lose or ignore a stop, and only a stopped process ends the run.
  it("a stop that has no effect escalates to a kill", async () => {
    const { daemon, runtime, id } = await running();
    daemon.on.set(`POST /containers/${id}/stop`, () => [204]);
    if (value(await runtime.stop(id, scope)).exitCode !== 137) expect.unreachable();
    if (!daemon.did(`POST /containers/${id}/kill`)) expect.unreachable();
  });

  it("a stop and kill without effect are never reported as a stop", async () => {
    const { daemon, runtime, id } = await running();
    daemon.on.set(`POST /containers/${id}/`, () => [204]);
    if (error(await runtime.stop(id, scope)).kind !== "termination_unconfirmed") expect.unreachable();
  });

  // Why: something can start it again right after the stop, and an answer without an exit code would hide that.
  it("a container seen running after its confirmed stop is not reported as stopped", async () => {
    const { daemon, runtime, id } = await running();
    let looks = 0;
    daemon.tamper = (c) => {
      if (daemon.did(`POST /containers/${id}/stop`) && ++looks > 1) json(c.State).Running = true;
    };
    if (error(await runtime.stop(id, scope)).kind !== "termination_unconfirmed") expect.unreachable();
  });

  // Why: only the container that was asked to stop can prove that it did.
  for (const [what, change] of [
    ["ID", (c) => Object.assign(c, { Id: "d".repeat(64) })],
    ["operation", (c) => Object.assign(labelsOf(c), { "factory.operation_id": "other" })],
  ] satisfies [string, (container: Json) => void][]) {
    it(`a stopped container with another ${what} does not confirm a stop`, async () => {
      const { daemon, runtime, id } = await running();
      daemon.on.set(`POST /containers/${id}/`, () => {
        daemon.tamper = (c) => {
          change(c);
          json(c.State).Running = false;
        };
        return [204];
      });
      if (error(await runtime.stop(id, scope)).kind !== "termination_unconfirmed") expect.unreachable();
    });
  }

  // Why: a database must survive a cancelled client that has already ended, but no caller may be told
  // that a client has ended while it still runs.
  for (const [name, policy, still, outcome, stops] of [
    ["an ended exec leaves the resource running", undefined, false, "exited_naturally", false],
    ["a running exec stops the resource", undefined, true, "container_stop", true],
    ["a running exec under confirm_only stays unconfirmed", "confirm_only", true, "termination_unconfirmed", false],
    ["stop_container always stops the resource", "stop_container", false, "container_stop", true],
  ] satisfies [string, ExecSpec["cancelPolicy"], boolean, string, boolean][]) {
    it(`cancelling: ${name}`, async () => {
      const { daemon, runtime, id, owner } = await resource();
      value(await runtime.start(id, owner));
      const closed = new AbortController();
      daemon.exec = () => ({ output: forever(closed.signal), running: still });
      const exec = value(await runtime.exec(id, owner, { argv: ["client"], ...(policy && { cancelPolicy: policy }) }));
      for await (const chunk of exec.stdout) {
        expect(Buffer.from(chunk).toString()).toBe("out");
        break;
      }
      const cancelled = exec.cancel();
      closed.abort();
      const result = await cancelled;
      if ((result.ok ? result.value.method : result.error.kind) !== outcome) expect.unreachable();
      expect(daemon.did(`POST /containers/${id}/stop`)).toBe(stops);
      if ((await exec.wait()).ok !== false) expect.unreachable();
    });
  }

  // Why: before its process exists an exec already reads as not running, and it may still start.
  for (const [what, seen] of [
    ["never started", { Pid: 0, ExitCode: null }],
    ["has no exit code", { ExitCode: null }],
    ["is another exec", { ID: "d".repeat(64) }],
    ["ran in another container", { ContainerID: "d".repeat(64) }],
  ] satisfies [string, Json][]) {
    it(`cancelling cannot call an exec ended that ${what}`, async () => {
      const { daemon, runtime, id, owner } = await resource();
      value(await runtime.start(id, owner));
      const closed = new AbortController();
      daemon.exec = () => ({ output: forever(closed.signal), seen });
      const exec = value(await runtime.exec(id, owner, { argv: ["client"], cancelPolicy: "confirm_only" }));
      const cancelled = exec.cancel();
      closed.abort();
      if (error(await cancelled).kind !== "termination_unconfirmed") expect.unreachable();
      if ((await exec.wait()).ok !== false) expect.unreachable();
    });
  }

  // Why: a caller may read only the first line. The rest must not block the exec from finishing.
  it("a reader that stops early does not stall the exec", async () => {
    const { daemon, runtime, id } = await running();
    const megabyte = frame("x".repeat(1024 * 1024));
    daemon.exec = () => ({
      output: (async function* () {
        for (let i = 0; i < 5; i++) yield megabyte;
      })(),
    });
    const exec = value(await runtime.exec(id, scope, { argv: ["agent"] }));
    for await (const _ of exec.stdout) break;
    expect(await exec.wait()).toStrictEqual({ ok: true, value: { exitCode: 0, oomKilledDuringExec: false } });
  }, 5000);

  // Why: a crash between creating a probe and deleting it leaves an object no other process knows about.
  it("health checks remove this instance's probes once they are stale, and nothing else", async () => {
    let now = 10_000_000;
    const { daemon, runtime, make } = setup({ now: () => now });
    daemon.on.set("DELETE /networks/", () => {
      throw new Error("crashed");
    });
    if ((await runtime.health()).status !== "unavailable") expect.unreachable();
    daemon.on.clear();
    const [left] = daemon.networks.values();
    if (!left) expect.unreachable();
    const copy = (digit: string, change: Json, label: Json = {}) => {
      const Id = digit.repeat(64);
      const Labels = { ...labelsOf(left), ...label };
      daemon.networks.set(Id, { ...left, Id, Name: `factory-probe-${randomUUID()}`, ...change, Labels });
      return Id;
    };
    const kept = [copy("a", {}, { "factory.probe": "other" }), copy("b", { Name: "other" })];
    // It may belong to a check that is still running, so it stays until it is old enough.
    const restarted = make();
    now += 60_000;
    if ((await restarted.health()).status !== "ok") expect.unreachable();
    expect<unknown>([...daemon.networks.keys()]).toStrictEqual([left.Id, ...kept]);
    now += 300_000;
    if ((await restarted.health()).status !== "ok") expect.unreachable();
    expect([...daemon.networks.keys()]).toStrictEqual(kept);
  });

  // Why: a name can pass to another network after it was listed. An ID cannot.
  it("a network that took over the name of a stale probe is left alone", async () => {
    const { daemon, runtime } = setup({ now: () => 10_000_000 });
    const Name = `factory-probe-${randomUUID()}`;
    const Id = "a".repeat(64);
    daemon.networks.set(Id, { Id, Name });
    const stale = {
      Id: "b".repeat(64),
      Name,
      Labels: { "factory.probe": "local", "factory.created_at_ms": "1" },
    };
    daemon.on.set("GET /networks?", () => [200, [stale]]);
    if ((await runtime.health()).status !== "ok") expect.unreachable();
    if (!daemon.did(`DELETE /networks/${stale.Id}`)) expect.unreachable();
    if (!daemon.networks.has(Id)) expect.unreachable();
  });

  for (const body of ['console.log("unexpected")', "process.exit(0)"]) {
    it(`the reporter refuses ${body} without crashing or printing a result`, async () => {
      const { runtime } = setup();
      let command: readonly string[] = [];
      await runReproduction({
        ...reproduction,
        runtime: {
          ...runtime,
          exec(...args) {
            command = args[2].argv;
            return runtime.exec(...args);
          },
        },
      });
      expect(command[0]).toBe("node");
      const reporterUrl = command.find((arg) => arg.startsWith("--test-reporter="));
      if (!reporterUrl) expect.unreachable();
      expect(decodeURIComponent(reporterUrl)).toContain(reproductionReporter.toString());
      const file = `/workspace/${reproduction.path}`;
      async function* events(refusal?: string) {
        if (refusal?.startsWith("console")) yield { type: "test:stdout", data: { file, message: "unexpected" } };
        if (refusal !== "process.exit(0)") {
          yield {
            type: "test:diagnostic",
            data: { file, message: JSON.stringify({ file: `file://${file}`, line: 1, column: 1, passed: true }) },
          };
          yield { type: "test:summary", data: { file, counts: { tests: 1 }, success: true } };
        }
        yield { type: "test:pass", data: { name: "sample", file, details: { type: "test" } } };
        yield { type: "test:summary", data: { counts: { tests: 1 }, success: true } };
      }
      let exitCode: number | undefined;
      const setExitCode = (code: number) => {
        exitCode = code;
      };
      expect(await Array.fromAsync(reproductionReporter(events(), setExitCode))).toStrictEqual([
        JSON.stringify({ name: "sample", file, passed: true, line: 1, column: 1 }),
      ]);
      expect(exitCode).toBeUndefined();
      const output = await Array.fromAsync(reproductionReporter(events(body), setExitCode));
      expect(exitCode).toBe(2);
      expect(output).toStrictEqual([]);
    });
  }

  it("a failed sandbox removal is reported separately", async () => {
    const { daemon, runtime } = setup();
    daemon.on.set("DELETE /containers/", () => [500]);
    expect(await runReproduction({ ...reproduction, runtime })).toStrictEqual({
      kind: "refused",
      reason: "cleanup_failed",
    });
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
