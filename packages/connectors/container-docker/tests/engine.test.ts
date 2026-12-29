import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as docker from "@acharapakha/factory-connectors/container-docker";
import type { ContainerRuntimeResult, LogChunk, OutputScanner } from "@acharapakha/factory-ports/container-runtime";

function failure<T>(result: ContainerRuntimeResult<T>) {
  if (result.ok) expect.unreachable("expected failure");
  return result.error;
}

async function* bytes(...chunks: Uint8Array[]) {
  yield* chunks;
}

const reply = (data: unknown, statusCode = 200): docker.EngineResponse => ({
  statusCode,
  body: bytes(Buffer.from(JSON.stringify(data))),
});

const modes = {
  "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
  "com.docker.network.bridge.gateway_mode_ipv6": "isolated",
};
const isEngineObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const network = { Internal: true, Options: modes, IPAM: { Config: [{ Subnet: "172.20.0.0/16" }] } };
const version = { Version: "28.0.0", ApiVersion: "1.48" };
const info = { ID: "engine", SecurityOptions: ["name=seccomp,profile=builtin"], CgroupVersion: "2" };
const netId = "a".repeat(64);
function fixture(
  overrides: Record<string, () => docker.EngineResponse> = {},
  options: Partial<docker.DockerEngineOptions> = {},
) {
  const calls: docker.EngineRequest[] = [];
  let made: Record<string, unknown> = {};
  const routes: Record<string, () => docker.EngineResponse> = {
    "GET /version": () => reply(version),
    "GET /info": () => reply(info),
    "POST /networks/create": () => reply({ Id: netId }, 201),
    "GET /networks/probe": () => reply(network),
    "DELETE /networks/probe": () => reply(null, 204),
    "GET /networks?label": () => reply([]),
    ...overrides,
  };
  const plain = (path: string) =>
    path.replace(/\?.*filters=.+$/, "?label").replace(/factory-probe-[a-f0-9-]+|a{64}/, "probe");
  const engine = docker.dockerEngine({
    fs: { isSocket: async (path) => !path.endsWith("regular") },
    ...options,
    transport: async (request) => {
      calls.push(request);
      if (request.path === "/networks/create") {
        if (!isEngineObject(request.body)) expect.unreachable();
        made = { Name: request.body.Name, Labels: request.body.Labels };
      }
      const route = routes[`${request.method} ${plain(request.path)}`];
      if (!route) throw new Error("unexpected request");
      const answer = route();
      if (request.method !== "GET" || !plain(request.path).includes("/probe") || answer.statusCode !== 200)
        return answer;
      // The daemon reports a probe with the name and labels it was created with.
      let text = "";
      for await (const chunk of answer.body) text += Buffer.from(chunk).toString();
      return reply({ Id: netId, ...made, ...JSON.parse(text) });
    },
  });
  return { engine, calls, paths: () => calls.map((call) => `${call.method} ${plain(call.path)}`) };
}

function frame(type: number, text: string) {
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(Buffer.byteLength(text), 4);
  return Buffer.concat([header, Buffer.from(text)]);
}

const clean: OutputScanner = { overlapBytes: 3, scan: () => ({ kind: "clean" }) };
function execution(
  body: AsyncIterable<Uint8Array>,
  opts: {
    inspectReply?: () => docker.EngineResponse;
    inspect?: unknown;
    status?: number;
    inspectStatus?: number;
    confirm?: boolean;
  } = {},
) {
  const output: LogChunk[] = [];
  let stops = 0;
  const { engine, paths, calls } = fixture({
    "POST /exec/job/start": () => ({ statusCode: opts.status ?? 101, contentType: "text/plain", body }),
    "GET /exec/job/json":
      opts.inspectReply ??
      (() =>
        reply(
          { ID: "job", ContainerID: "box", ...(opts.inspect ?? { Pid: 123, Running: false, ExitCode: 17 }) },
          opts.inspectStatus,
        )),
  });
  const run = (scanner?: OutputScanner, signal?: AbortSignal) =>
    engine.execStream({
      id: "job",
      containerId: "box",
      ...(scanner && { scanner }),
      ...(signal && { signal }),
      onOutput: (chunk) => {
        output.push(chunk);
      },
      terminate: async () => {
        stops++;
        if (opts.confirm === false)
          return { ok: false, error: { kind: "termination_unconfirmed", id: "box", reason: "still running" } };
        return { ok: true, value: { terminated: true, method: "container_stop" } };
      },
    });
  return {
    run,
    output,
    paths,
    calls,
    stops: () => stops,
    text: (stream: LogChunk["stream"]) =>
      Buffer.concat(output.filter((o) => o.stream === stream).map((o) => o.chunk)).toString(),
  };
}

describe("engine", () => {
  describe("local daemon", () => {
    it("remote and malformed endpoints cannot bypass local mount checks", async () => {
      for (const host of [
        "tcp://host",
        "ssh://host",
        "http://host",
        "https://host",
        "unix://relative",
        "unix:///tmp/socket?x",
        "",
      ]) {
        const { engine, calls } = fixture({}, { env: { DOCKER_HOST: host } });
        const result = await engine.health();
        if (result.status !== "unavailable") expect.unreachable();
        expect(result.reason).toMatch(/local-unix-socket-only/);
        if (calls.length !== 0) expect.unreachable();
      }
      for (const socketPath of ["relative", "/tmp/regular", "tcp://host"]) {
        const { engine, calls } = fixture({}, { socketPath });
        if ((await engine.health()).status !== "unavailable") expect.unreachable();
        if (calls.length !== 0) expect.unreachable();
      }
    });
    describe("ambient Docker host", () => {
      let old: string | undefined;
      beforeEach(() => {
        old = process.env.DOCKER_HOST;
        process.env.DOCKER_HOST = "tcp://poison";
      });
      afterEach(() => {
        if (old === undefined) delete process.env.DOCKER_HOST;
        else process.env.DOCKER_HOST = old;
      });

      it("only explicit configuration can override local socket discovery", async () => {
        const env = { DOCKER_HOST: "unix:///explicit.sock" };
        for (const [options, expected] of [
          [{ socketPath: "/first.sock", env }, /^\/first\.sock$/],
          [{ env }, /^\/explicit\.sock$/],
          [{}, /\/\.orbstack\/run\/docker\.sock$/],
          [
            {
              fs: { isSocket: async (p: string) => p === "/var/run/docker.sock" },
            },
            /^\/var\/run\/docker\.sock$/,
          ],
        ] as const) {
          const { engine, calls } = fixture({}, options);
          if ((await engine.health()).status !== "ok") expect.unreachable();
          expect(calls[0]?.socketPath ?? "").toMatch(expected);
        }
      });
    });
    it("old or ambiguous engine versions cannot authorize probe writes", async () => {
      for (const candidate of [
        { ...version, ApiVersion: "1.9" },
        { ...version, Version: "27.5.1" },
        { ...version, ApiVersion: "1.48x" },
        {},
      ]) {
        const { engine, paths } = fixture({ "GET /version": () => reply(candidate) });
        if ((await engine.health()).status !== "unavailable") expect.unreachable();
        expect(paths()).toStrictEqual(["GET /version"]);
      }
    });
    it("only the same daemon and version may reuse a verified internal bridge", async () => {
      let daemon = info;
      let current = version;
      const { engine, calls } = fixture({ "GET /info": () => reply(daemon), "GET /version": () => reply(current) });
      expect(await engine.health()).toStrictEqual({
        status: "ok",
        engineVersion: "28.0.0",
        apiVersion: "1.48",
        security: {
          isolatedGateway: true,
          appArmor: false,
          seccomp: true,
          cgroupVersion: "2",
        },
      });
      await engine.health();
      daemon = { ...info, ID: "other" };
      await engine.health();
      current = { ...version, Version: "28.0.1" };
      await engine.health();
      const creates = calls.filter((c) => c.path === "/networks/create");
      if (creates.length !== 3) expect.unreachable();
      expect(creates[0]?.body).toMatchObject({ Driver: "bridge", Internal: true, Options: modes });
      if (calls.filter((c) => c.method === "DELETE").length !== 3) expect.unreachable();
    });
    it("echoed options alone cannot prove isolation, and failed inspections still remove the probe", async () => {
      for (const inspect of [
        { ...network, Internal: false },
        { ...network, Options: {} },
        { ...network, IPAM: {} },
        { ...network, IPAM: { Config: [] } },
        { ...network, IPAM: { Config: [{}, { Gateway: "<nil>" }] } },
        { ...network, IPAM: { Config: [{ Gateway: null }] } },
        null,
      ]) {
        const { engine, paths } = fixture({ "GET /networks/probe": () => reply(inspect) });
        if ((await engine.health()).status !== "unavailable") expect.unreachable();
        expect(paths().at(-1)).toBe(`DELETE /networks/probe`);
      }
    });
    it("a failed cleanup cannot leave a cached health success", async () => {
      const { engine, paths } = fixture({ "DELETE /networks/probe": () => reply({}, 403) });
      if ((await engine.health()).status !== "unavailable") expect.unreachable();
      if ((await engine.health()).status !== "unavailable") expect.unreachable();
      if (paths().filter((p) => p === "POST /networks/create").length !== 2) expect.unreachable();
    });
    it("missing security options cannot be treated as an AppArmor-free host", async () => {
      for (const security of [undefined, null, ["name=apparmor", 42], ["apparmor"]]) {
        const { engine } = fixture({ "GET /info": () => reply({ ...info, SecurityOptions: security }) });
        if ((await engine.health()).status !== "unavailable") expect.unreachable();
      }
    });
  });

  describe("probe recovery", () => {
    const create = "POST /networks/create";
    it("lost create replies are resolved by name and cleaned up by ID", async () => {
      for (const [lost, seen, removed] of [
        [() => expect.unreachable("dropped"), {}, true],
        [() => ({ statusCode: 201, body: bytes(Buffer.from("{")) }), {}, true],
        [() => reply({}, 201), {}, true],
        // Whatever has the name now, only a probe with this instance's label may go.
        [() => expect.unreachable("dropped"), { Labels: {} }, false],
        [() => expect.unreachable("dropped"), undefined, false],
      ] as const) {
        const { engine, calls } = fixture({
          [create]: lost,
          "GET /networks/probe": () => (seen ? reply(seen) : reply({}, 404)),
        });
        const result = await engine.health();
        if (result.status !== "unavailable") expect.unreachable();
        expect(result.reason).not.toBe("not_found");
        const after = calls.slice(calls.findIndex((c) => c.path === "/networks/create") + 1);
        expect(after[0]?.path ?? "").toMatch(/^\/networks\/factory-probe-[a-f0-9-]{36}$/);
        expect(after.slice(1).map((c) => `${c.method} ${c.path}`)).toStrictEqual(
          removed ? [`DELETE /networks/${netId}`] : [],
        );
      }
    });
    it("cleanup failures take precedence over lost create replies", async () => {
      const { engine } = fixture({
        [create]: () => reply({}, 201),
        "DELETE /networks/probe": () => reply({ message: "cleanup failed" }, 500),
      });
      expect(await engine.health()).toStrictEqual({
        status: "unavailable",
        reason: "Docker refused removeNetwork: cleanup failed",
      });
    });
    it("name conflicts never delete someone else's probe", async () => {
      const { engine, paths } = fixture({ [create]: () => reply({}, 409) });
      expect(await engine.health()).toStrictEqual({ status: "unavailable", reason: "conflict" });
      expect(paths().at(-1)).toBe(create);
    });
  });

  it("a security option counts only under its exact name", async () => {
    const { engine } = fixture({
      "GET /info": () => reply({ ...info, SecurityOptions: ["name=apparmor", "name=seccomp-extra"] }),
    });
    const result = await engine.health();
    if (result.status !== "ok") expect.unreachable();
    expect(result.security).toMatchObject({ appArmor: true, seccomp: false });
  });

  describe("non-TTY exec", () => {
    it("headers, UTF-8 bytes and empty frames can split anywhere under a misleading content type", async () => {
      const wire = Buffer.concat([frame(1, "aπ"), frame(2, ""), frame(2, "error"), frame(1, "z")]);
      const job = execution(bytes(...Array.from(wire, (b) => Buffer.of(b))), { status: 200 });
      expect(await job.run()).toStrictEqual({ ok: true, value: 17 });
      expect(job.stops()).toBe(0);
      expect(job.text("stdout")).toBe("aπz");
      expect(job.text("stderr")).toBe("error");
      expect(job.paths()).toStrictEqual(["POST /exec/job/start", "GET /exec/job/json"]);
      expect(job.calls[0]?.body).toMatchObject({ Tty: false, Detach: false });
    });
    it("a retry cannot start the same exec twice", async () => {
      const job = execution(bytes());
      const results = await Promise.all([job.run(), job.run()]);
      if (results.filter((r) => r.ok).length !== 1) expect.unreachable();
      if (job.paths().filter((path) => path.endsWith("/start")).length !== 1) expect.unreachable();
    });
    it("stdout and successful upgrade cannot prove a process started", async () => {
      const job = execution(bytes(frame(1, "success")), { inspect: { Pid: 0, Running: false, ExitCode: 0 } });
      if (failure(await job.run()).kind !== "exec_failed") expect.unreachable();
      expect(job.stops()).toBe(0);
      expect(job.text("stdout")).toBe("success");
    });
    it("a lost or unfinished exec cannot manufacture an exit code", async () => {
      for (const [inspectStatus, inspect, expected] of [
        [404, {}, "invalid_state"],
        [500, {}, "io"],
        [200, { Running: true, Pid: 0, ExitCode: null }, "invalid_state"],
        [200, { Pid: 0 }, "io"],
        [200, { Running: true, Pid: 2, ExitCode: 0 }, "invalid_state"],
        [200, { Running: false, Pid: 2, ExitCode: null }, "io"],
        [200, { Running: false, Pid: -1, ExitCode: 0 }, "io"],
        [200, { ID: "other", Running: false, Pid: 2, ExitCode: 0 }, "io"],
        [200, { ContainerID: "other", Running: false, Pid: 2, ExitCode: 0 }, "io"],
      ] as const) {
        const job = execution(bytes(), { inspectStatus, inspect });
        if (failure(await job.run()).kind !== expected) expect.unreachable();
        expect(job.stops()).toBe(1);
      }
    });
    it("only a definitive start rejection can skip termination after a start error", async () => {
      for (const [status, stops] of [
        [404, 0],
        [409, 0],
        [500, 1],
      ] as const) {
        const job = execution(bytes(), { status });
        expect(failure(await job.run()).kind).toBe(stops ? "io" : "invalid_state");
        expect(job.stops()).toBe(stops);
      }
    });
    for (const phase of ["headers", "body"]) {
      it(`transport TimeoutError on inspection ${phase} requires a stop`, async () => {
        const job = execution(bytes(), {
          inspectReply: () => {
            const error = new DOMException("expired", "TimeoutError");
            if (phase === "headers") throw error;
            async function* stalled() {
              yield Buffer.from("{");
              throw error;
            }
            return { statusCode: 200, body: stalled() };
          },
        });
        expect(failure(await job.run())).toStrictEqual({
          kind: "timeout",
          operation: "inspectExec",
          timeoutMs: 10_000,
        });
        expect(job.stops()).toBe(1);
      });
    }
    it("an unfinished exec requires a confirmed stop even with PID zero", async () => {
      const job = execution(bytes(), { inspect: { Running: true, Pid: 0, ExitCode: null }, confirm: false });
      if (failure(await job.run()).kind !== "termination_unconfirmed") expect.unreachable();
      expect(job.stops()).toBe(1);
    });
    it("aborting inspection overrides an apparent exit and requires termination", async () => {
      const controller = new AbortController();
      const job = execution(bytes(), {
        inspectReply: () => {
          controller.abort();
          return reply({ ID: "job", ContainerID: "box", Running: false, Pid: 2, ExitCode: 0 });
        },
        confirm: false,
      });
      if (failure(await job.run(undefined, controller.signal)).kind !== "termination_unconfirmed") expect.unreachable();
      if (job.calls.at(-1)?.signal?.aborted !== true) expect.unreachable();
      expect(job.stops()).toBe(1);
    });
    it("a truncated or invalid frame never completes as a clean exec", async () => {
      const reserved = frame(1, "text");
      reserved[2] = 1;
      for (const wire of [reserved, frame(3, "error"), frame(1, "x").subarray(0, 7), frame(2, "x").subarray(0, 8)]) {
        const job = execution(bytes(wire));
        if (failure(await job.run()).kind !== "io") expect.unreachable();
        expect(job.output).toStrictEqual([]);
      }
    });
    it("abort closes the stream without releasing a pending tail or polling for success", async () => {
      const controller = new AbortController();
      let closed = false;
      async function* source() {
        try {
          yield frame(1, "abc");
          controller.abort();
          yield frame(2, "late");
        } finally {
          closed = true;
        }
      }
      const job = execution(source());
      if (failure(await job.run(clean, controller.signal)).kind !== "io") expect.unreachable();
      expect<unknown>(closed).toBe(true);
      expect(job.output).toStrictEqual([]);
      expect(job.stops()).toBe(1);
      if (job.calls.length !== 1) expect.unreachable();
    });
    it("clean prefixes stream before EOF and each channel flushes its own rescanned tail", async () => {
      const windows: string[] = [];
      const job = execution(source());
      async function* source() {
        yield frame(1, "hello");
        expect(job.text("stdout")).toBe("he");
        yield frame(2, "abc");
        yield frame(1, "!");
      }
      expect(
        await job.run({
          ...clean,
          scan: (window) => {
            windows.push(Buffer.from(window).toString());
            return { kind: "clean" };
          },
        }),
      ).toStrictEqual({ ok: true, value: 17 });
      expect(job.text("stdout")).toBe("hello!");
      expect(job.text("stderr")).toBe("abc");
      expect(windows.slice(0, 3)).toStrictEqual(["hello", "abc", "llo!"]);
      expect(windows.slice(3).sort()).toStrictEqual(["abc", "lo!"]);
    });
    it("an interleaved split token blocks both channels and terminates before reporting the match", async () => {
      const events: unknown[] = [];
      const job = execution(bytes(frame(2, "safe tok"), frame(1, "x"), frame(2, "en"), frame(1, "late")));
      const error = failure(
        await job.run({
          overlapBytes: 5,
          scan: (window) =>
            Buffer.from(window).includes("token")
              ? { kind: "blocked", encoding: "raw", matchIndexes: [0] }
              : { kind: "clean" },
          onMatch: (event) => {
            events.push(event);
          },
        }),
      );
      expect(error).toStrictEqual({ kind: "output_secret_blocked", id: "box", encoding: "raw" });
      expect(events).toStrictEqual([{ containerId: "box", stream: "stderr", encoding: "raw" }]);
      expect(job.text("stderr")).toBe("saf");
      expect(job.text("stdout")).toBe("");
      expect(job.stops()).toBe(1);
    });
    it("unavailable, throwing and invalid scanners never release unverified output or private reasons", async () => {
      for (const scanner of [
        { ...clean, scan: () => ({ kind: "unavailable", reason: "canary" }) as const },
        {
          ...clean,
          scan: () => {
            throw new Error("canary");
          },
        },
        { ...clean, overlapBytes: 0 },
      ]) {
        const job = execution(bytes(frame(1, "secret")));
        const error = failure(await job.run(scanner));
        if (error.kind !== "scan_unavailable") expect.unreachable();
        if (JSON.stringify(error).includes("canary")) expect.unreachable();
        expect(job.output).toStrictEqual([]);
        if (job.calls.length) expect(job.stops()).toBe(1);
      }
    });
    it("replacing a scanner after dispatch cannot release a token", async () => {
      const job = execution(bytes(frame(1, "secret")));
      const scanner: OutputScanner = {
        ...clean,
        scan: () => ({ kind: "blocked", matchIndexes: [0], encoding: "raw" }),
      };
      const result = job.run(scanner);
      scanner.scan = clean.scan;
      if (failure(await result).kind !== "output_secret_blocked") expect.unreachable();
      expect(job.output).toStrictEqual([]);
    });
    it("a failing observer cannot mask a block or expose private diagnostics", async () => {
      const events: unknown[] = [];
      const { engine } = fixture({
        "POST /exec/job/start": () => ({ statusCode: 101, body: bytes(frame(1, "secret")) }),
      });
      const result = await engine.execStream({
        id: "job",
        containerId: "box",
        scanner: {
          ...clean,
          scan: () => ({ kind: "blocked", matchIndexes: [0], encoding: "canary https://name:password@host" }),
          onMatch: (event) => {
            events.push(event);
            throw new Error("canary");
          },
        },
        onOutput: () => expect.unreachable("blocked"),
        terminate: async () => ({ ok: true, value: { terminated: true, method: "container_stop" } }),
      });
      if (failure(result).kind !== "output_secret_blocked") expect.unreachable();
      if (events.length !== 1) expect.unreachable();
      expect(JSON.stringify({ result, events })).not.toMatch(/canary|password/);
    });
    it("a failed final scan with unconfirmed termination must bar retry", async () => {
      const job = execution(bytes(frame(1, "abc")), { confirm: false });
      let scanned = false;
      const result = await job.run({
        ...clean,
        scan: () => {
          if (scanned) return { kind: "unavailable", reason: "lost" };
          scanned = true;
          return { kind: "clean" };
        },
      });
      if (failure(result).kind !== "termination_unconfirmed") expect.unreachable();
      expect(job.stops()).toBe(1);
      expect(job.output).toStrictEqual([]);
    });
  });

  describe("daemon answers", () => {
    it("the daemon's own text never reaches health or an error", async () => {
      const said = () => reply({ message: "bad TOKEN=pass12" }, 500);
      const health = await fixture({ "GET /version": said }).engine.health();
      expect(health).toStrictEqual({ status: "unavailable", reason: "Docker request failed" });
      for (const operation of ["start", "kill"] as const) {
        const error = JSON.stringify(failure(await docker.daemonAnswer(operation, "id", said())));
        expect(error).toMatch(/500/);
        expect(error).not.toMatch(/pass12/);
      }
    });
    // Why: without the daemon's words nobody can tell a full machine from a broken request, and they can quote a login.
    it("a refused change says why, without a path, a quoted part or a value", async () => {
      for (const [said, told] of [
        [
          'invalid mount config for type "bind": bind source path does not exist: /Users/some one/data',
          "invalid mount config for type …: bind source path does not exist: …",
        ],
        ["bad TOKEN=pass12 at the end", "bad …"],
        ['bad "TOKEN=pass \\" word" end', "bad …"],
        ["network 5f2c9d not found", "network …"],
      ] as const)
        expect(
          failure(await docker.daemonAnswer("createContainer", "base", reply({ message: said }, 400))),
        ).toStrictEqual({
          kind: "io",
          statusCode: 400,
          message: `Docker refused createContainer: ${told}`,
        });
      expect(failure(await docker.daemonAnswer("createContainer", "base", reply(null, 400)))).toMatchObject({
        message: "Docker request failed",
      });
    });
    // Why: the owner can end this one alone, and only if told that networks are what is missing.
    it("a machine without room for a network says what to do", async () => {
      const full = reply({ message: "all predefined address pools have been fully subnetted" }, 400);
      const error = failure(await docker.daemonAnswer("createNetwork", "name", full));
      if (error.kind !== "io") expect.unreachable();
      expect(JSON.stringify(error)).toMatch(/fully subnetted\. Remove networks that nothing uses/);
    });
    it("an already satisfied start or stop is idempotent, other redirects are errors", async () => {
      for (const operation of ["start", "stop"] as const)
        if (!(await docker.daemonAnswer(operation, "id", reply(null, 304))).ok) expect.unreachable();
      if (failure(await docker.daemonAnswer("kill", "id", reply(null, 304))).kind !== "io") expect.unreachable();
    });
    it("container create 404 identifies the missing image", async () => {
      expect(failure(await docker.daemonAnswer("createContainer", "base", reply({}, 404)))).toStrictEqual({
        kind: "image_not_found",
        image: "base",
      });
    });
    it("state, name, attachment, capability and absence errors require distinct recovery", async () => {
      for (const [operation, status, kind] of [
        ["createContainer", 409, "conflict"],
        ["createNetwork", 409, "conflict"],
        ["kill", 409, "invalid_state"],
        ["remove", 409, "invalid_state"],
        ["createExec", 409, "invalid_state"],
        ["removeNetwork", 403, "network_in_use"],
        ["start", 400, "start_failed"],
        ["start", 500, "start_failed"],
        ["logs", 501, "unsupported"],
        ["inspectImage", 404, "image_not_found"],
        ["inspectNetwork", 404, "not_found"],
        ["inspectContainer", 404, "not_found"],
        ["inspectExec", 404, "invalid_state"],
        ["startExec", 409, "invalid_state"],
        ["start", 503, "io"],
      ] as const)
        expect(failure(await docker.daemonAnswer(operation, "id", reply(null, status))).kind, operation).toBe(kind);
    });
  });
});
