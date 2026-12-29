// Runs the port's conformance suite against a real Docker Engine. It needs the image from
// images/build.sh.
// Every object carries a label or instance name unique to its fixture, and only those are removed.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type EngineTransport, httpTransport } from "@acharapakha/factory-connectors/container-docker";
import {
  type ConformanceRuntime,
  containerRuntimeConformance,
} from "@acharapakha/factory-ports/container-runtime/conformance";
import { attempt, daemon, docker, idOf, isRecord, node, removeLabelled, serve, withHostConfig } from "./docker.ts";

const testLabel = "factory-conformance";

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
    return withHostConfig(reply, { ReadonlyRootfs: false });
  };
}

// The image itself has no template, so the suite runs one that adds this file, for the hook to restore.
const settings = ".agent/settings.json";
const templated = `factory-conformance-${randomUUID()}`;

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
    imagePolicy: { mode: "local_dev", localTrustedImages: { "sandbox-base": { tag: `${templated}:local` } } },
  });
  return {
    runtime,
    sandboxImage: `${templated}:local`,
    sandboxProfileClass: "sandbox-base",
    sandboxProvider: "claude",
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
      mutateHarnessConfig: (marker) => ["sh", "-c", `printf %s "$1" > "$HOME/${settings}"`, "sh", marker],
      readHarnessConfig: ["sh", "-c", `cat "$HOME/${settings}"`],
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
      expect.unreachable("the resource never logged its marker");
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
      await attempt([() => removeLabelled(`${testLabel}=${id}`), dispose]);
    },
  };
}

async function started(runtime: Awaited<ReturnType<typeof docker>>["runtime"]) {
  const scope = { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" } as const;
  const net = await runtime.createNetwork({
    operationId: "net",
    scope: { kind: "sandbox-network", projectId: "p", runId: "r" },
  });
  if (!net.ok) expect.unreachable();
  const box = await runtime.createSandbox({
    operationId: "box",
    scope,
    provider: "claude",
    profileClass: "sandbox-base",
    image: "sandbox-base:local",
    workspace: "isolated_clone",
    networkId: net.value.id,
    env: {},
  });
  if (!box.ok) expect.unreachable(JSON.stringify(box));
  expect(await runtime.start(box.value.id, scope)).toStrictEqual({ ok: true, value: undefined });
  return { runtime, id: box.value.id, scope, network: net.value };
}

describe("docker", () => {
  beforeAll(async () => {
    const id = idOf(
      await daemon("POST", "/containers/create", {
        Image: "sandbox-base:local",
        User: "0:0",
        Entrypoint: [
          "sh",
          "-c",
          'mkdir -p "$(dirname "$0")" && echo template > "$0"',
          `/etc/factory/harness/${settings}`,
        ],
      }),
    );
    try {
      await daemon("POST", `/containers/${id}/start`);
      const end = await daemon("POST", `/containers/${id}/wait`);
      if (!(isRecord(end) && end.StatusCode === 0)) expect.unreachable();
      await daemon("POST", `/commit?container=${id}&repo=${templated}&tag=local`);
    } finally {
      await daemon("DELETE", `/containers/${id}?force=1`);
    }
  });

  afterAll(() => daemon("DELETE", `/images/${templated}:local`));

  containerRuntimeConformance("Docker Engine", open);

  describe("engine lifecycle", () => {
    let fixture: Awaited<ReturnType<typeof docker>>;
    let dispose: (() => Promise<void>) | undefined;
    beforeEach(async () => {
      fixture = await docker();
      dispose = fixture.dispose;
    });
    afterEach(async () => {
      const close = dispose;
      dispose = undefined;
      await close?.();
    });

    // Why: the suite runs an image made for it. This is the one that agents get.
    it("sandbox-base becomes ready with every setting read back", async () => {
      const { runtime, id, scope } = await started(fixture.runtime);
      // A stop signal sent before the keeper listens is lost, and the kill that follows exits with 137.
      const stopped = await runtime.stop(id, scope);
      expect(stopped).toStrictEqual({ ok: true, value: { exitCode: 0, oomKillSeen: false, error: null } });
    });

    // Why: a command reads its input until end of file, and may also exit without reading any of it.
    it("input reaches the process with an end of file, and an unread input does no harm", async () => {
      const { runtime, id, scope } = await started(fixture.runtime);
      const stdin = Buffer.alloc(3_000_000, "x");
      for (const [argv, expected] of [
        [["wc", "-c"], "3000000\n"],
        [["echo", "done"], "done\n"],
      ] as const) {
        const exec = await runtime.exec(id, scope, { argv, stdin });
        if (!exec.ok) expect.unreachable();
        let text = "";
        for await (const chunk of exec.value.stdout) text += Buffer.from(chunk).toString();
        if (text !== expected) expect.unreachable();
        expect(await exec.value.wait()).toStrictEqual({ ok: true, value: { exitCode: 0, oomKilledDuringExec: false } });
      }
    });

    // Why: the suite never waits for an exit, mounts resource data or publishes a port, and the engine
    // echoes each of these in its own form.
    it("a resource with read-only data and a port reports its exit to every waiter", async () => {
      const { runtime, dataRoot } = fixture;
      const net = await runtime.createNetwork({
        operationId: "net",
        scope: { kind: "resource-network", projectId: "p" },
      });
      if (!net.ok) expect.unreachable();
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
      if (!box.ok) expect.unreachable(JSON.stringify(box));
      const { id } = box.value;
      expect(await runtime.start(id, scope)).toStrictEqual({ ok: true, value: undefined });
      const info = await runtime.inspect(id, scope);
      if (!info.ok) expect.unreachable();
      expect(info.value.mounts).toStrictEqual([{ source, target: "/data", readOnly: true }]);
      const interrupted = await runtime.wait(id, scope, { signal: AbortSignal.timeout(50) });
      if (interrupted.ok !== false) expect.unreachable();
      const exit = { ok: true, value: { exitCode: 7, oomKillSeen: false, error: null } };
      expect<unknown>(await runtime.wait(id, scope)).toStrictEqual(exit);
      expect<unknown>(await runtime.wait(id, scope)).toStrictEqual(exit);
    });

    // Why: the engine hides a container that never started from its network filter and deletes the network
    // under it, and the container's next start then fails.
    it("a container that never started still keeps its network in use", async () => {
      const { runtime } = fixture;
      const scope = { kind: "resource-network", projectId: "p" } as const;
      const net = await runtime.createNetwork({ operationId: "net", scope });
      if (!net.ok) expect.unreachable();
      const box = await runtime.createResource({
        operationId: "db",
        scope: { kind: "resource", projectId: "p", resourceId: "db" },
        image: "sandbox-base:local",
        networkId: net.value.id,
        limits: { pids: 32, memoryBytes: 64 * 1024 * 1024, cpus: 0.5, shmBytes: 1024 * 1024 },
      });
      if (!box.ok) expect.unreachable(JSON.stringify(box));
      const refused = await runtime.removeNetwork(net.value.id, scope);
      if (refused.ok) expect.unreachable();
      if (refused.error.kind !== "network_in_use") expect.unreachable();
      expect(await runtime.removeNetwork(net.value.id, scope, { force: true })).toStrictEqual({
        ok: true,
        value: undefined,
      });
    });
  });
});
