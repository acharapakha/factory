// Runs the port's conformance suite against a real Docker Engine. It needs the images from
// images/build.sh and, on a host with AppArmor, the sandbox-agy profile loaded.
// Every object carries a label or instance name unique to its fixture, and only those are removed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import {
  type DockerRuntimeOptions,
  dockerRuntime,
  type EngineRequest,
  type EngineTransport,
  httpTransport,
} from "@acharapakha/factory-connector-container-docker";
import type {
  ContainerRuntime,
  ContainerScope,
  ProviderKind,
  SandboxCreateSpec,
  SandboxProfileClass,
} from "@acharapakha/factory-ports/container-runtime";
import {
  type ConformanceRuntime,
  containerRuntimeConformance,
  type ExpectedMount,
} from "@acharapakha/factory-ports/container-runtime/conformance";

const profileDir = resolve(import.meta.dirname, "../../../images/sandbox-base");
const socketPath =
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const testLabel = "factory-conformance";
const localImage = (name: SandboxProfileClass) => ({ tag: `${name}:local` });

async function daemon(method: EngineRequest["method"], path: string, body?: unknown): Promise<unknown> {
  const reply = await httpTransport({ socketPath, method, path, ...(body !== undefined && { body }) });
  const chunks: Uint8Array[] = [];
  for await (const chunk of reply.body) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  assert.ok(reply.statusCode < 300, `${method} ${path.split("?")[0]} answered ${reply.statusCode}`);
  return path.includes("/logs") || !text ? text : JSON.parse(text);
}
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
function idOf(value: unknown): string {
  assert.ok(isRecord(value) && typeof value.Id === "string");
  return value.Id;
}
async function listed(path: string, label: string): Promise<string[]> {
  const query = `filters=${encodeURIComponent(JSON.stringify({ label: [label] }))}`;
  const items = await daemon("GET", `${path}${query}`);
  assert.ok(Array.isArray(items));
  return items.map(idOf);
}

// The host prepares each directory before a create: owner only, plus the sandbox user on Linux.
function provision(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (process.platform !== "linux") return;
  const acl = `u:10001:rwX,d:u:10001:rwX,d:u:${process.getuid?.()}:rwX,d:g::---,d:o::---`;
  execFileSync("setfacl", ["-m", acl, path]);
}

type SandboxScope = Extract<ContainerScope, { kind: "sandbox" }>;
interface Faults {
  create?: "before" | "after";
  readback?: boolean;
  stop?: Set<string>;
}

/** Break exactly one exchange with the daemon, as a lost reply or a daemon that ignores a field would. */
function faulty(faults: Faults): EngineTransport {
  return async (request) => {
    const { method, path } = request;
    if (method === "POST" && path.startsWith("/containers/create") && faults.create) {
      const when = faults.create;
      delete faults.create;
      if (when === "after") await httpTransport(request);
      throw new Error("connection reset");
    }
    const ending = /^\/containers\/\w+\/(stop|kill)\b/.exec(path)?.[1];
    if (ending && faults.stop?.delete(ending)) throw new Error("connection reset");
    const reply = await httpTransport(request);
    if (!faults.readback || method !== "GET" || !/^\/containers\/\w+\/json$/.test(path)) return reply;
    faults.readback = false;
    const chunks: Uint8Array[] = [];
    for await (const chunk of reply.body) chunks.push(chunk);
    const seen: unknown = JSON.parse(Buffer.concat(chunks).toString());
    assert.ok(isRecord(seen) && isRecord(seen.HostConfig));
    seen.HostConfig.ReadonlyRootfs = false;
    return {
      ...reply,
      body: (async function* () {
        yield Buffer.from(JSON.stringify(seen));
      })(),
    };
  };
}

async function docker(options: Partial<DockerRuntimeOptions> = {}, provider: ProviderKind = "agy") {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "factory-conformance-")));
  const instanceId = `conformance-${randomUUID()}`;
  const mounts = (scope: SandboxScope, workspace: SandboxCreateSpec["workspace"]): ExpectedMount[] => {
    const project = join(dataRoot, "projects", scope.projectId);
    const home = join(project, "harness-home", provider, scope.assignmentId);
    return [
      ...(workspace === "none"
        ? []
        : [{ source: join(project, "runs", scope.runId, "workspace"), target: "/workspace", readOnly: false }]),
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
  async function dispose() {
    const label = `factory.instance=${instanceId}`;
    for (const id of await listed("/containers/json?all=true&", label))
      await daemon("DELETE", `/containers/${id}?force=1&v=1`);
    for (const id of await listed("/networks?", label)) await daemon("DELETE", `/networks/${id}`);
    rmSync(dataRoot, { recursive: true, force: true });
  }
  return { runtime, dataRoot, mounts, dispose };
}

const node = (script: string, ...args: string[]) => ["node", "-e", script, ...args];
const serve = (marker: string) =>
  node("process.on('SIGTERM',()=>process.exit(0));console.log(process.argv[1]);setInterval(()=>{},1e6)", marker);
const settings = "$HOME/.gemini/antigravity-cli/settings.json";

async function open(): Promise<ConformanceRuntime> {
  const id = randomUUID();
  const outsider = async () =>
    idOf(
      await daemon("POST", `/containers/create?name=factory-conformance-${randomUUID()}`, {
        Image: "sandbox-base:local",
        Cmd: ["sleep", "600"],
        Labels: { [testLabel]: id },
        HostConfig: { CapDrop: ["ALL"] },
      }),
    );
  const authorized = await outsider();
  const unauthorized = await outsider();
  await daemon("POST", `/containers/${authorized}/start`);
  const faults: Faults = {};
  let clock = 0;
  const { runtime, mounts, dispose } = await docker({
    proxyContainerId: authorized,
    transport: faulty(faults),
    now: () => Date.now() + clock,
  });
  return {
    runtime,
    sandboxImage: "sandbox-agy:local",
    sandboxProfileClass: "sandbox-agy",
    sandboxProvider: "agy",
    resourceImage: "sandbox-base:local",
    authorizedProxyContainerId: authorized,
    unauthorizedProxyContainerId: unauthorized,
    commands: {
      echo: (message) => node("process.stdout.write(process.argv[1])", message),
      echoStderr: (message) => node("process.stderr.write(process.argv[1])", message),
      emitFrames: (frames) =>
        node(
          `(async()=>{for(const f of JSON.parse(process.argv[1])){await new Promise(r=>process[f.stream].write(f.text,r));await new Promise(r=>setTimeout(r,30))}})()`,
          JSON.stringify(frames),
        ),
      instantFail: ["sh", "-c", "exit 3"],
      sleepLong: ["sleep", "600"],
      mutateHarnessConfig: (marker) => ["sh", "-c", `printf %s "$1" > "${settings}"`, "sh", marker],
      readHarnessConfig: ["sh", "-c", `cat "${settings}"`],
      resourceEmitLog: serve,
      triggerOom: node("const a=[];for(;;)a.push(Buffer.alloc(16777216,1))"),
      verifyHardening: [
        "sh",
        "-c",
        `[ "$(id -u):$(id -g)" = 10001:10001 ] && ! touch /usr/x && touch /tmp/x &&
        [ "$(grep -cE '^(CapEff:\\s0+|NoNewPrivs:\\s1|Seccomp:\\s2)$' /proc/self/status)" = 3 ]`,
      ],
      probeUpstreamDns: node(
        "require('dns').promises.resolve4('example.com').then(()=>process.exit(1),()=>process.exit(0));setTimeout(()=>process.exit(0),3000)",
      ),
    },
    expectedSandboxMounts: mounts,
    advanceClock: (ms) => {
      clock += ms;
    },
    createUnmanagedContainer: outsider,
    async waitForResourceLogReady(container, marker) {
      for (let i = 0; i < 100; i++) {
        if (String(await daemon("GET", `/containers/${container}/logs?stdout=1`)).includes(marker)) return;
        await new Promise((done) => setTimeout(done, 50));
      }
      assert.fail("the resource never logged its marker");
    },
    faults: {
      failNextCreateWithUnknownOutcome: () => {
        faults.create = "before";
      },
      failNextCreateAfterCommitWithUnknownOutcome: () => {
        faults.create = "after";
      },
      failNextStopWithUnconfirmedTermination: () => {
        faults.stop = new Set(["stop", "kill"]);
      },
      injectNextReadbackMismatch: () => {
        faults.readback = true;
      },
    },
    async dispose() {
      for (const container of await listed("/containers/json?all=true&", `${testLabel}=${id}`))
        await daemon("DELETE", `/containers/${container}?force=1&v=1`);
      await dispose();
    },
  };
}

containerRuntimeConformance("Docker Engine", open);

async function started(t: TestContext, profileClass: SandboxProfileClass, provider: ProviderKind) {
  const { runtime, dispose } = await docker({}, provider);
  t.after(dispose);
  const scope = { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" } as const;
  const net = await runtime.createNetwork({
    operationId: "net",
    scope: { kind: "sandbox-network", projectId: "p", runId: "r" },
  });
  assert.ok(net.ok);
  const box = await runtime.createSandbox({
    operationId: "box",
    scope,
    provider,
    profileClass,
    image: `${profileClass}:local`,
    authMode: "native_isolated",
    workspace: "isolated_clone",
    networkId: net.value.id,
    env: {},
  });
  assert.ok(box.ok, JSON.stringify(box));
  assert.deepEqual(await runtime.start(box.value.id, scope), { ok: true, value: undefined });
  return { runtime, id: box.value.id, scope, network: net.value };
}

// Why: the suite runs one image. The strict images have another AppArmor profile, and two of them
// refuse any command but their own, so the keeper and its readiness check take another entrypoint.
for (const [profileClass, provider] of [
  ["sandbox-base", "agy"],
  ["sandbox-claude", "claude"],
  ["sandbox-codex", "codex"],
] as const) {
  test(`${profileClass} becomes ready with every setting read back`, async (t) => {
    const { runtime, id, scope } = await started(t, profileClass, provider);
    // A stop signal sent before the keeper listens is lost, and the kill that follows exits with 137.
    const stopped = await runtime.stop(id, scope);
    assert.deepEqual(stopped, { ok: true, value: { exitCode: 0, oomKillSeen: false, error: null } });
  });
}

// Why: a CLI reads its prompt until end of file, and may also exit without reading any of it.
test("input reaches the process with an end of file, and an unread input does no harm", async (t) => {
  const { runtime, id, scope } = await started(t, "sandbox-base", "agy");
  const stdin = Buffer.alloc(3_000_000, "x");
  for (const [argv, expected] of [
    [["wc", "-c"], "3000000\n"],
    [["echo", "done"], "done\n"],
  ] as const) {
    const exec = await runtime.exec(id, scope, { argv, stdin });
    assert.ok(exec.ok);
    let text = "";
    for await (const chunk of exec.value.stdout) text += Buffer.from(chunk).toString();
    assert.equal(text, expected);
    assert.deepEqual(await exec.value.wait(), { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } });
  }
});

// Why: the suite never waits for an exit, mounts resource data or publishes a port, and the engine
// echoes each of these in its own form.
test("a resource with read-only data and a port reports its exit to every waiter", async (t) => {
  const { runtime, dataRoot, dispose } = await docker();
  t.after(dispose);
  const net = await runtime.createNetwork({ operationId: "net", scope: { kind: "resource-network", projectId: "p" } });
  assert.ok(net.ok);
  const scope = { kind: "resource", projectId: "p", resourceId: "db" } as const;
  const source = join(dataRoot, "projects/p/resources/db/data");
  mkdirSync(source, { recursive: true, mode: 0o700 });
  const box = await runtime.createResource({
    operationId: "db",
    scope,
    image: "sandbox-base:local",
    networkId: net.value.id,
    command: ["sh", "-c", "sleep 3; exit 7"],
    mounts: [{ relativeSubpath: "data", target: "/data", readOnly: true }],
    loopbackPorts: [{ containerPort: 5432 }],
    limits: { pids: 32, memoryBytes: 64 * 1024 * 1024, cpus: 0.5, shmBytes: 1024 * 1024 },
  });
  assert.ok(box.ok, JSON.stringify(box));
  const { id } = box.value;
  assert.deepEqual(await runtime.start(id, scope), { ok: true, value: undefined });
  const info = await runtime.inspect(id, scope);
  assert.ok(info.ok);
  assert.deepEqual(info.value.mounts, [{ source, target: "/data", readOnly: true }]);
  const interrupted = await runtime.wait(id, scope, { signal: AbortSignal.timeout(50) });
  assert.equal(interrupted.ok, false);
  const exit = { ok: true, value: { exitCode: 7, oomKillSeen: false, error: null } };
  assert.deepEqual(await runtime.wait(id, scope), exit);
  assert.deepEqual(await runtime.wait(id, scope), exit);
});

// Why: the engine hides a container that never started from its network filter and deletes the network
// under it, and the container's next start then fails.
test("a container that never started still keeps its network in use", async (t) => {
  const { runtime, dispose } = await docker();
  t.after(dispose);
  const scope = { kind: "resource-network", projectId: "p" } as const;
  const net = await runtime.createNetwork({ operationId: "net", scope });
  assert.ok(net.ok);
  const box = await runtime.createResource({
    operationId: "db",
    scope: { kind: "resource", projectId: "p", resourceId: "db" },
    image: "sandbox-base:local",
    networkId: net.value.id,
    limits: { pids: 32, memoryBytes: 64 * 1024 * 1024, cpus: 0.5, shmBytes: 1024 * 1024 },
  });
  assert.ok(box.ok, JSON.stringify(box));
  const refused = await runtime.removeNetwork(net.value.id, scope);
  assert.ok(!refused.ok);
  assert.equal(refused.error.kind, "network_in_use");
  assert.deepEqual(await runtime.removeNetwork(net.value.id, scope, { force: true }), { ok: true, value: undefined });
});
