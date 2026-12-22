import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type DockerRuntimeOptions,
  dockerRuntime,
  type EngineRequest,
} from "@acharapakha/factory-connector-container-docker";
import type {
  ContainerRuntime,
  ContainerRuntimeResult,
  ExecSpec,
  ManagedItem,
  OutputScanner,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
function json(value: unknown): Json {
  assert.ok(isJson(value));
  return value;
}
function value<T>(result: ContainerRuntimeResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
}
function error(result: ContainerRuntimeResult<unknown>) {
  if (result.ok) assert.fail("expected failure");
  return result.error;
}

const imageId = `sha256:${"b".repeat(64)}`;
const profileDir = resolve(import.meta.dirname, "../../../images/sandbox-base");
const scope = { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" } as const;
const netScope = { kind: "sandbox-network", projectId: "p", runId: "r" } as const;
const proxyContainerId = "f".repeat(64);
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
  /** Changes what a container inspection reports. */
  tamper: (container: Json) => void = () => {};
  /** The exit code and output of an exec. The readiness check runs as an exec too. */
  exec: (cmd: unknown[]) => { code?: number; output?: AsyncIterable<Uint8Array>; running?: boolean } = () => ({});
  readonly #execs = new Map<string, unknown[]>();
  #next = 1;

  readonly transport = async (request: EngineRequest) => {
    const { method, path } = request;
    this.calls.push(`${method} ${path}`);
    const known = [...this.on].find(([prefix]) => `${method} ${path}`.startsWith(prefix));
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
    if (kind === "images") return [200, { Id: imageId, Os: "linux", Architecture: "arm64" }];
    if (kind === "exec") {
      const run = this.exec(this.#execs.get(key) ?? []);
      if (action === "start") return [101, run.output ?? (async function* () {})()];
      return [200, { Pid: 9, Running: run.running ?? false, ExitCode: run.running ? null : (run.code ?? 0) }];
    }
    const store = kind === "networks" ? this.networks : this.containers;
    if (key === "create") {
      const request = json(body);
      const Id = (this.#next++).toString(16).padStart(64, "0");
      if (kind === "networks") {
        store.set(Id, { ...request, Id, IPAM: { Config: [{}] }, Containers: {} });
        return [201, { Id }];
      }
      const { HostConfig, Image, NetworkingConfig: _net, ...Config } = request;
      const { Mounts, NetworkMode } = json(HostConfig);
      assert.ok(Array.isArray(Mounts) && typeof NetworkMode === "string");
      const net = String(this.networks.get(NetworkMode)?.Name);
      store.set(Id, {
        Id,
        Name: `/${new URLSearchParams(query).get("name")}`,
        Image: imageId,
        Config: { ...Config, Image },
        HostConfig: { ...json(HostConfig), CapAdd: null, IpcMode: "private" },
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
    if (action === "start") Object.assign(state, { Status: "running", Running: true });
    if (action === "stop" || action === "kill")
      Object.assign(state, { Status: "exited", Running: false, ExitCode: 137 });
    if (action === "exec") {
      const Id = (this.#next++).toString(16).padStart(64, "e");
      const { Cmd } = json(body);
      assert.ok(Array.isArray(Cmd));
      this.#execs.set(Id, Cmd);
      return [201, { Id }];
    }
    return [action === "wait" || action === "connect" || action === "disconnect" ? 200 : 204];
  }

  did = (prefix: string) => this.calls.some((call) => call.startsWith(prefix));
}

function setup(t: TestContext, extra: Partial<DockerRuntimeOptions> = {}) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "runtime-")));
  t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
  const project = join(dataRoot, "projects/p");
  const home = join(project, "harness-home/agy/a");
  for (const dir of [home, join(project, "runs/r/workspace")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const daemon = new Daemon();
  const options: DockerRuntimeOptions = {
    dataRoot,
    profileDir,
    instanceId: "local",
    socketPath: "/test.sock",
    proxyContainerId,
    keeperReadyTimeoutMs: 200,
    imagePolicy: {
      mode: "local_dev",
      localTrustedImages: {
        "sandbox-base": { tag: "base" },
        "sandbox-agy": { tag: "agy" },
        "sandbox-claude": { tag: "claude" },
        "sandbox-codex": { tag: "codex" },
      },
    },
    fs: { isSocket: async () => true, readdir: async () => [], readFile: async () => "" },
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
    authMode: "native_isolated",
    workspace: "isolated_clone",
    networkId: net.id,
    env: { FACTORY_RUN_TOKEN: "canary-value" },
    outputScanner: clean,
  };
  Object.assign(spec, change);
  return { net, spec, box: await runtime.createSandbox(spec) };
}
async function running(t: TestContext) {
  const all = setup(t);
  const { net, box } = await sandbox(all.runtime);
  const { id } = value(box);
  value(await all.runtime.start(id, scope));
  all.daemon.calls.length = 0;
  return { ...all, net, id };
}
async function resource(t: TestContext) {
  const all = setup(t);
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

// Why: the daemon answers 201 to settings it ignores or fills in, so each one must be caught by reading it back.
for (const [field, change] of [
  ["Labels", (c) => Object.assign(json(json(c.Config).Labels), { "factory.run_id": "other" })],
  ["Env", (c) => Object.assign(json(c.Config), { Env: [] })],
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
  test(`a container whose ${field} differs from the request is removed`, async (t) => {
    const { daemon, runtime } = setup(t);
    daemon.tamper = change;
    const failed = error((await sandbox(runtime)).box);
    assert.equal(failed.kind, "readback_mismatch");
    assert.equal(failed.field, field);
    assert.equal(daemon.containers.size, 0);
  });
}

// Why: a network that only echoes its options still lets the sandbox reach the host.
test("a sandbox network with a gateway is deleted, not returned", async (t) => {
  const { daemon, runtime } = setup(t);
  daemon.on.set("GET /networks/", ({ path }) => {
    const net = json(daemon.networks.get(path.slice("/networks/".length)));
    return [200, { ...net, IPAM: { Config: [{ Gateway: "172.18.0.1" }] } }];
  });
  assert.equal(error(await runtime.createNetwork({ operationId: "net", scope: netScope })).kind, "unsupported");
  assert.equal(daemon.networks.size, 0);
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
  test(`a sandbox with ${reason} is stopped and can never run an exec`, async (t) => {
    const { daemon, runtime } = setup(t);
    const { id } = value((await sandbox(runtime)).box);
    arrange(daemon);
    assert.equal(error(await runtime.start(id, scope)).kind, kind);
    assert.ok(daemon.did(`POST /containers/${id}/stop`));
    Object.assign(json(daemon.containers.get(id)?.State), { Status: "running", Running: true });
    assert.equal(error(await runtime.exec(id, scope, { argv: ["agent"] })).kind, "policy_violation");
  });
}

// Why: the daemon resolves a bind mount at start, so a directory opened up since create must stop it.
test("a home exposed after create is refused before the container starts", async (t) => {
  const { daemon, runtime, home } = setup(t);
  const { id } = value((await sandbox(runtime)).box);
  chmodSync(home, 0o755);
  assert.equal(error(await runtime.start(id, scope)).kind, "policy_violation");
  assert.ok(!daemon.did(`POST /containers/${id}/start`));
});

// Why: only the instance that made the request knows what to compare, and labels alone prove no restriction.
test("another connector instance can stop and remove a container but not start it or run anything", async (t) => {
  const { runtime, make } = setup(t);
  const { id } = value((await sandbox(runtime)).box);
  const restarted = make();
  assert.equal(error(await restarted.start(id, scope)).kind, "policy_violation");
  value(await runtime.start(id, scope));
  assert.equal(error(await restarted.exec(id, scope, { argv: ["agent"] })).kind, "policy_violation");
  value(await restarted.stop(id, scope));
  value(await restarted.remove(id, scope));
});

// Why: names and short IDs are valid to the daemon but can point at another container later.
test("only a full ID reaches the daemon", async (t) => {
  const { daemon, runtime } = setup(t);
  for (const id of ["name", "a".repeat(12), "../networks/x"]) {
    assert.equal(error(await runtime.remove(id, scope, { force: true })).kind, "invalid_spec");
    assert.equal(error(await runtime.removeNetwork(id, netScope, { force: true })).kind, "invalid_spec");
  }
  assert.deepEqual(daemon.calls, []);
});

// Why: a caller that skips the type checker must not match a label that is missing.
test("an incomplete scope owns nothing", async (t) => {
  const { daemon, runtime, id } = await running(t);
  const partial = { ...scope, assignmentId: undefined } as unknown as typeof scope;
  assert.equal(error(await runtime.remove(id, partial, { force: true })).kind, "invalid_spec");
  assert.deepEqual(daemon.calls, []);
});

// Why: a create whose reply was lost has not been read back yet, so reconciliation must do it.
test("reconciling a lost create removes a container that does not match", async (t) => {
  const { daemon, runtime } = setup(t);
  daemon.on.set("GET /containers/", () => [500, {}]);
  assert.equal(error((await sandbox(runtime)).box).kind, "io");
  assert.equal(daemon.containers.size, 1);
  daemon.on.clear();
  daemon.tamper = (c) => Object.assign(json(c.HostConfig), { Privileged: true });
  assert.equal(error(await runtime.reconcileContainer("box", scope)).kind, "readback_mismatch");
  assert.equal(daemon.containers.size, 0);
});
test("a container whose create reply was lost can be recovered and started", async (t) => {
  const { daemon, runtime } = setup(t);
  daemon.on.set("POST /containers/create", (request) => {
    daemon.on.clear();
    void daemon.transport(request);
    throw new Error("connection reset");
  });
  assert.equal(error((await sandbox(runtime)).box).kind, "unavailable");
  const found = value(await runtime.reconcileContainer("box", scope));
  assert.ok(found);
  value(await runtime.start(found.id, scope));
});

// Why: a second request under the same operation must not get the first one's container removed as a mismatch.
test("a lost create with another specification conflicts and leaves the first container alone", async (t) => {
  const { daemon, runtime } = setup(t);
  const { spec, box } = await sandbox(runtime);
  value(box);
  daemon.on.set("POST /containers/create", () => {
    throw new Error("connection reset");
  });
  assert.equal(error(await runtime.createSandbox({ ...spec, limits: { pids: 5 } })).kind, "unavailable");
  assert.equal(error(await runtime.reconcileContainer("box", scope)).kind, "conflict");
  assert.equal(daemon.containers.size, 1);
});

// Why: a daemon error can quote the request, which holds the run's token.
test("a daemon error cannot repeat a value from the environment", async (t) => {
  const { daemon, runtime } = setup(t);
  daemon.on.set("POST /containers/create", () => [400, { message: "bad value canary-value" }]);
  const { box, spec } = await sandbox(runtime);
  assert.doesNotMatch(JSON.stringify(box), /canary-value/);
  daemon.on.clear();
  const { id } = value(await runtime.createSandbox(spec));
  value(await runtime.start(id, scope));
  daemon.on.set(`POST /containers/${id}/exec`, () => [500, { message: "bad value canary-second" }]);
  const exec = await runtime.exec(id, scope, { argv: ["agent"], env: { FACTORY_RUN_TOKEN: "canary-second" } });
  assert.doesNotMatch(JSON.stringify(exec), /canary/);
  daemon.on.clear();
  daemon.on.set("POST /exec/", () => [500, { message: "bad value canary-second" }]);
  const failing = value(
    await runtime.exec(id, scope, { argv: ["agent"], env: { FACTORY_RUN_TOKEN: "canary-second" } }),
  );
  const ended = await failing.wait();
  assert.equal(ended.ok, false);
  assert.doesNotMatch(JSON.stringify(ended), /canary/);
});

// Why: the daemon rejects a repeated attach or detach, but the caller's request is already met.
test("repeated attach and detach succeed only when the inspection agrees", async (t) => {
  const { daemon, runtime, net, id } = await running(t);
  const target = { role: "managed", containerId: id, scope } as const;
  daemon.on.set(`POST /networks/${net.id}/`, ({ path }) => [path.endsWith("/connect") ? 403 : 500, {}]);
  value(await runtime.connectNetwork(net.id, netScope, target));
  assert.equal(error(await runtime.disconnectNetwork(net.id, netScope, target)).kind, "io");
  daemon.tamper = (c) => Object.assign(json(c.NetworkSettings), { Networks: {} });
  value(await runtime.disconnectNetwork(net.id, netScope, target));
  assert.equal(error(await runtime.connectNetwork(net.id, netScope, target)).kind, "io");
});

// Why: forcing a network away must not cut off a container this connector does not own.
test("a forced network removal leaves a foreign container attached", async (t) => {
  const { daemon, runtime, net } = await running(t);
  daemon.on.set("GET /containers/json", () => [200, [{ Id: "c".repeat(64), Labels: {} }]]);
  assert.equal(error(await runtime.removeNetwork(net.id, netScope, { force: true })).kind, "network_in_use");
  assert.ok(!daemon.did("DELETE") && !daemon.did("POST"));
});

// Why: a network can be an orphan in the control state while one of its containers was just kept.
test("reaping keeps a network whose container was kept", async (t) => {
  const { daemon, runtime, net, id } = await running(t);
  const report = value(
    await runtime.reapOrphans({
      snapshotTakenAtMs: Number.MAX_SAFE_INTEGER - 1,
      activeIds: new Set([id]),
      confirmOrphan: async () => "orphan",
    }),
  );
  assert.deepEqual(report.removedNetworks, []);
  assert.deepEqual(report.failed, [{ id: net.id, error: { kind: "network_in_use", id: net.id } }]);
  assert.ok(!daemon.did("POST"));
});

// Why: age unknown is not age zero, and an owner can change while the control state is being asked.
test("reaping skips an unknown age and rechecks the owner after confirmation", async (t) => {
  const { daemon, runtime, id } = await running(t);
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
  assert.deepEqual(value(await reap(async () => "orphan")).skippedNewer, [id]);
  labels["factory.created_at_ms"] = created;
  const report = value(
    await reap(async () => {
      labels["factory.instance"] = "other";
      return "orphan";
    }),
  );
  assert.equal(report.failed[0]?.error.kind, "policy_violation");
  assert.ok(daemon.containers.has(id));
});

// Why: the daemon can lose or ignore a stop, and only a stopped process ends the run.
test("a stop that has no effect escalates to a kill", async (t) => {
  const { daemon, runtime, id } = await running(t);
  daemon.on.set(`POST /containers/${id}/stop`, () => [204]);
  assert.equal(value(await runtime.stop(id, scope)).exitCode, 137);
  assert.ok(daemon.did(`POST /containers/${id}/kill`));
});
test("a stop and kill without effect are never reported as a stop", async (t) => {
  const { daemon, runtime, id } = await running(t);
  daemon.on.set(`POST /containers/${id}/`, () => [204]);
  assert.equal(error(await runtime.stop(id, scope)).kind, "termination_unconfirmed");
});

async function* forever(signal: AbortSignal) {
  yield frame("out");
  await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("closed"))));
}

// Why: a database must survive a cancelled client that has already ended, but no caller may be told
// that a client has ended while it still runs.
for (const [name, policy, still, outcome, stops] of [
  ["an ended exec leaves the resource running", undefined, false, "exited_naturally", false],
  ["a running exec stops the resource", undefined, true, "container_stop", true],
  ["a running exec under confirm_only stays unconfirmed", "confirm_only", true, "termination_unconfirmed", false],
  ["stop_container always stops the resource", "stop_container", false, "container_stop", true],
] satisfies [string, ExecSpec["cancelPolicy"], boolean, string, boolean][]) {
  test(`cancelling: ${name}`, async (t) => {
    const { daemon, runtime, id, owner } = await resource(t);
    value(await runtime.start(id, owner));
    const closed = new AbortController();
    daemon.exec = () => ({ output: forever(closed.signal), running: still });
    const exec = value(await runtime.exec(id, owner, { argv: ["client"], ...(policy && { cancelPolicy: policy }) }));
    for await (const chunk of exec.stdout) {
      assert.equal(Buffer.from(chunk).toString(), "out");
      break;
    }
    const cancelled = exec.cancel();
    closed.abort();
    const result = await cancelled;
    assert.equal(result.ok ? result.value.method : result.error.kind, outcome);
    assert.equal(daemon.did(`POST /containers/${id}/stop`), stops);
    assert.equal((await exec.wait()).ok, false);
  });
}

// Why: a caller may read only the first line. The rest must not block the exec from finishing.
test("a reader that stops early does not stall the exec", { timeout: 5000 }, async (t) => {
  const { daemon, runtime, id } = await running(t);
  const megabyte = frame("x".repeat(1024 * 1024));
  daemon.exec = () => ({
    output: (async function* () {
      for (let i = 0; i < 5; i++) yield megabyte;
    })(),
  });
  const exec = value(await runtime.exec(id, scope, { argv: ["agent"] }));
  for await (const _ of exec.stdout) break;
  assert.deepEqual(await exec.wait(), { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } });
});
