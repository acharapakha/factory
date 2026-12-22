import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as docker from "@acharapakha/factory-connectors/container-docker";
import type { ContainerRuntimeResult, LogChunk, OutputScanner } from "@acharapakha/factory-ports/container-runtime";

function failure<T>(result: ContainerRuntimeResult<T>) {
  if (result.ok) assert.fail("expected failure");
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
const image = `sha256:${"f".repeat(64)}`;
const netId = "a".repeat(64);
const probeId = "b".repeat(64);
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
    "GET /containers/json?label": () => reply([]),
    "POST /containers/create": () => reply({ Id: probeId }, 201),
    "POST /containers/probe/start": () => reply(null, 204),
    "GET /containers/probe/json": () => reply({ AppArmorProfile: "sandbox-agy" }),
    "DELETE /containers/probe?force=1&v=1": () => reply(null, 204),
    ...overrides,
  };
  const plain = (path: string) =>
    path
      .replace(/^\/containers\/create\?name=.+$/, "/containers/create")
      .replace(/\?.*filters=.+$/, "?label")
      .replace(/factory-probe-[a-f0-9-]+|[ab]{64}/, "probe");
  const engine = docker.dockerEngine({
    fs: {
      isSocket: async (path) => !path.endsWith("regular"),
      readdir: async () => {
        throw new Error("denied");
      },
      readFile: async () => {
        throw new Error("missing");
      },
    },
    ...options,
    transport: async (request) => {
      calls.push(request);
      if (request.path.startsWith("/networks/create") || request.path.startsWith("/containers/create")) {
        assert.ok(isEngineObject(request.body));
        const query = new URL(request.path, "http://local").searchParams;
        made = { Name: request.body.Name ?? query.get("name"), Labels: request.body.Labels };
      }
      const route = routes[`${request.method} ${plain(request.path)}`];
      if (!route) throw new Error("unexpected request");
      const answer = route();
      if (request.method !== "GET" || !plain(request.path).includes("/probe") || answer.statusCode !== 200)
        return answer;
      // The daemon reports a probe with the name and labels it was created with.
      let text = "";
      for await (const chunk of answer.body) text += Buffer.from(chunk).toString();
      const Id = request.path.startsWith("/networks") ? netId : probeId;
      return reply({ Id, ...made, ...JSON.parse(text) });
    },
  });
  return { engine, calls, paths: () => calls.map((call) => `${call.method} ${plain(call.path)}`) };
}

describe("local daemon", () => {
  test("remote and malformed endpoints cannot bypass local mount checks", async () => {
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
      assert.equal(result.status, "unavailable");
      assert.match(result.reason, /local-unix-socket-only/);
      assert.equal(calls.length, 0);
    }
    for (const socketPath of ["relative", "/tmp/regular", "tcp://host"]) {
      const { engine, calls } = fixture({}, { socketPath });
      assert.equal((await engine.health()).status, "unavailable");
      assert.equal(calls.length, 0);
    }
  });
  test("only explicit configuration can override local socket discovery", async (t) => {
    const old = process.env.DOCKER_HOST;
    t.after(() => {
      if (old === undefined) delete process.env.DOCKER_HOST;
      else process.env.DOCKER_HOST = old;
    });
    process.env.DOCKER_HOST = "tcp://poison";
    const env = { DOCKER_HOST: "unix:///explicit.sock" };
    for (const [options, expected] of [
      [{ socketPath: "/first.sock", env }, /^\/first\.sock$/],
      [{ env }, /^\/explicit\.sock$/],
      [{}, /\/\.orbstack\/run\/docker\.sock$/],
      [
        {
          fs: {
            isSocket: async (p: string) => p === "/var/run/docker.sock",
            readdir: async () => [],
            readFile: async () => "",
          },
        },
        /^\/var\/run\/docker\.sock$/,
      ],
    ] as const) {
      const { engine, calls } = fixture({}, options);
      assert.equal((await engine.health()).status, "ok");
      assert.match(calls[0]?.socketPath ?? "", expected);
    }
  });
  test("old or ambiguous engine versions cannot authorize probe writes", async () => {
    for (const candidate of [
      { ...version, ApiVersion: "1.9" },
      { ...version, Version: "27.5.1" },
      { ...version, ApiVersion: "1.48x" },
      {},
    ]) {
      const { engine, paths } = fixture({ "GET /version": () => reply(candidate) });
      assert.equal((await engine.health()).status, "unavailable");
      assert.deepEqual(paths(), ["GET /version"]);
    }
  });
  test("only the same daemon and version may reuse a verified internal bridge", async () => {
    let daemon = info;
    let current = version;
    const { engine, calls } = fixture({ "GET /info": () => reply(daemon), "GET /version": () => reply(current) });
    assert.deepEqual(await engine.health(), {
      status: "ok",
      engineVersion: "28.0.0",
      apiVersion: "1.48",
      security: {
        isolatedGateway: true,
        appArmor: false,
        appArmorSource: "absent",
        appArmorProfilesLoaded: [],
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
    assert.equal(creates.length, 3);
    assert.partialDeepStrictEqual(creates[0]?.body, { Driver: "bridge", Internal: true, Options: modes });
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 3);
  });
  test("echoed options alone cannot prove isolation, and failed inspections still remove the probe", async () => {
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
      assert.equal((await engine.health()).status, "unavailable");
      assert.equal(paths().at(-1), `DELETE /networks/probe`);
    }
  });
  test("a failed cleanup cannot leave a cached health success", async () => {
    const { engine, paths } = fixture({ "DELETE /networks/probe": () => reply({}, 403) });
    assert.equal((await engine.health()).status, "unavailable");
    assert.equal((await engine.health()).status, "unavailable");
    assert.equal(paths().filter((p) => p === "POST /networks/create").length, 2);
  });
  test("missing security options cannot be treated as an AppArmor-free host", async () => {
    for (const security of [undefined, null, ["name=apparmor", 42], ["apparmor"]]) {
      const { engine } = fixture({ "GET /info": () => reply({ ...info, SecurityOptions: security }) });
      assert.equal((await engine.health()).status, "unavailable");
    }
  });
});

const armor = { "GET /info": () => reply({ ...info, SecurityOptions: ["name=apparmor", "name=seccomp-extra"] }) };
describe("probe recovery", () => {
  for (const kind of ["network", "container"]) {
    const resource = `${kind}s`;
    const create = `POST /${resource}/create`;
    const suffix = resource === "containers" ? "?force=1&v=1" : "";
    const remove = `DELETE /${resource}/probe${suffix}`;
    test(`lost ${kind} create replies are resolved by name and cleaned up by ID`, async () => {
      const inspect = `GET /${resource}/probe${resource === "containers" ? "/json" : ""}`;
      for (const [lost, seen, removed] of [
        [() => assert.fail("dropped"), {}, true],
        [() => ({ statusCode: 201, body: bytes(Buffer.from("{")) }), {}, true],
        [() => reply({}, 201), {}, true],
        // Whatever has the name now, only a probe with this instance's label may go.
        [() => assert.fail("dropped"), { Labels: {} }, false],
        [() => assert.fail("dropped"), undefined, false],
      ] as const) {
        const { engine, calls } = fixture(
          { ...armor, [create]: lost, [inspect]: () => (seen ? reply(seen) : reply({}, 404)) },
          { probeImageId: image },
        );
        const result = await engine.health();
        assert.equal(result.status, "unavailable");
        assert.notEqual(result.reason, "not_found");
        const after = calls.slice(calls.findIndex((c) => c.path.startsWith(`/${resource}/create`)) + 1);
        assert.match(after[0]?.path ?? "", new RegExp(`^/${resource}/factory-probe-[a-f0-9-]{36}`));
        const id = resource === "networks" ? netId : probeId;
        assert.deepEqual(
          after.slice(1).map((c) => `${c.method} ${c.path}`),
          removed ? [`DELETE /${resource}/${id}${suffix}`] : [],
        );
      }
    });
    test(`${kind} cleanup failures take precedence over lost create replies`, async () => {
      const { engine } = fixture(
        {
          ...armor,
          [create]: () => reply({}, 201),
          [remove]: () => reply({ message: "cleanup failed" }, 500),
        },
        { probeImageId: image },
      );
      assert.deepEqual(await engine.health(), { status: "unavailable", reason: "Docker request failed" });
    });
    test(`${kind} name conflicts never delete someone else's probe`, async () => {
      const { engine, paths } = fixture({ ...armor, [create]: () => reply({}, 409) }, { probeImageId: image });
      assert.deepEqual(await engine.health(), { status: "unavailable", reason: "conflict" });
      assert.ok(paths().at(-1)?.startsWith(create));
    });
  }
  test("a missing probe image is reported without deleting a container", async () => {
    const { engine, paths } = fixture(
      { ...armor, "POST /containers/create": () => reply({}, 404) },
      { probeImageId: image },
    );
    assert.deepEqual(await engine.health(), { status: "unavailable", reason: "image_not_found" });
    assert.ok(paths().at(-1)?.startsWith("POST /containers/create"));
  });
});

describe("AppArmor detection", () => {
  test("only enforced names count, regardless of folder suffix or a similar security option", async () => {
    const { engine, paths } = fixture(armor, {
      fs: {
        isSocket: async () => true,
        readdir: async (path) => {
          assert.equal(path, "/sys/kernel/security/apparmor/policy/profiles");
          return ["first.1", "other.2"];
        },
        readFile: async (path) =>
          path.endsWith("/name")
            ? path.includes("first")
              ? "sandbox-agy\n"
              : "ignored"
            : path.includes("first")
              ? "enforce\n"
              : "complain",
      },
    });
    const result = await engine.health();
    assert.equal(result.status, "ok");
    assert.partialDeepStrictEqual(result.security, {
      appArmor: true,
      appArmorSource: "policy_folder",
      appArmorProfilesLoaded: ["sandbox-agy"],
      seccomp: false,
    });
    assert.ok(!paths().some((p) => p.startsWith("POST /containers/create")));
  });
  test("an unreadable policy needs an immutable start probe and authoritative profile readback", async () => {
    for (const [statusCode, profile, loaded] of [
      [204, "sandbox-agy", true],
      [400, "sandbox-agy", false],
      [204, "", false],
    ] as const) {
      const { engine, calls, paths } = fixture(
        {
          ...armor,
          "POST /containers/probe/start": () => reply(null, statusCode),
          "GET /containers/probe/json": () => reply({ AppArmorProfile: profile }),
        },
        { probeImageId: image },
      );
      const result = await engine.health();
      assert.equal(result.status, "ok");
      assert.equal(result.security.appArmorSource, "probe_container");
      assert.deepEqual(result.security.appArmorProfilesLoaded, loaded ? ["sandbox-agy"] : []);
      assert.partialDeepStrictEqual(calls.find((c) => c.path.startsWith("/containers/create"))?.body, {
        Image: image,
        HostConfig: { SecurityOpt: ["apparmor=sandbox-agy"], NetworkMode: "none" },
      });
      assert.ok(paths().includes("DELETE /containers/probe?force=1&v=1"));
    }
  });
  test("a daemon fault during the start probe cannot establish profile absence", async () => {
    const { engine, paths } = fixture(
      {
        ...armor,
        "POST /containers/probe/start": () => reply({}, 500),
      },
      { probeImageId: image },
    );
    assert.equal((await engine.health()).status, "unavailable");
    assert.ok(paths().includes("DELETE /containers/probe?force=1&v=1"));
  });
  test("no tag or missing probe image can run when host policy is unreadable", async () => {
    for (const options of [{}, { probeImageId: "example:latest" }]) {
      const { engine, paths } = fixture(armor, options);
      assert.equal((await engine.health()).status, "unavailable");
      assert.ok(!paths().some((p) => p.startsWith("POST /containers/create")));
    }
  });
});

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

describe("non-TTY exec", () => {
  test("headers, UTF-8 bytes and empty frames can split anywhere under a misleading content type", async () => {
    const wire = Buffer.concat([frame(1, "aπ"), frame(2, ""), frame(2, "error"), frame(1, "z")]);
    const job = execution(bytes(...Array.from(wire, (b) => Buffer.of(b))), { status: 200 });
    assert.deepEqual(await job.run(), { ok: true, value: 17 });
    assert.equal(job.stops(), 0);
    assert.equal(job.text("stdout"), "aπz");
    assert.equal(job.text("stderr"), "error");
    assert.deepEqual(job.paths(), ["POST /exec/job/start", "GET /exec/job/json"]);
    assert.partialDeepStrictEqual(job.calls[0]?.body, { Tty: false, Detach: false });
  });
  test("a retry cannot start the same exec twice", async () => {
    const job = execution(bytes());
    const results = await Promise.all([job.run(), job.run()]);
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(job.paths().filter((path) => path.endsWith("/start")).length, 1);
  });
  test("stdout and successful upgrade cannot prove a process started", async () => {
    const job = execution(bytes(frame(1, "success")), { inspect: { Pid: 0, Running: false, ExitCode: 0 } });
    assert.equal(failure(await job.run()).kind, "exec_failed");
    assert.equal(job.stops(), 0);
    assert.equal(job.text("stdout"), "success");
  });
  test("a lost or unfinished exec cannot manufacture an exit code", async () => {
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
      assert.equal(failure(await job.run()).kind, expected);
      assert.equal(job.stops(), 1);
    }
  });
  test("only a definitive start rejection can skip termination after a start error", async () => {
    for (const [status, stops] of [
      [404, 0],
      [409, 0],
      [500, 1],
    ] as const) {
      const job = execution(bytes(), { status });
      assert.equal(failure(await job.run()).kind, stops ? "io" : "invalid_state");
      assert.equal(job.stops(), stops);
    }
  });
  for (const phase of ["headers", "body"]) {
    test(`transport TimeoutError on inspection ${phase} requires a stop`, async () => {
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
      assert.deepEqual(failure(await job.run()), { kind: "timeout", operation: "inspectExec", timeoutMs: 10_000 });
      assert.equal(job.stops(), 1);
    });
  }
  test("an unfinished exec requires a confirmed stop even with PID zero", async () => {
    const job = execution(bytes(), { inspect: { Running: true, Pid: 0, ExitCode: null }, confirm: false });
    assert.equal(failure(await job.run()).kind, "termination_unconfirmed");
    assert.equal(job.stops(), 1);
  });
  test("aborting inspection overrides an apparent exit and requires termination", async () => {
    const controller = new AbortController();
    const job = execution(bytes(), {
      inspectReply: () => {
        controller.abort();
        return reply({ ID: "job", ContainerID: "box", Running: false, Pid: 2, ExitCode: 0 });
      },
      confirm: false,
    });
    assert.equal(failure(await job.run(undefined, controller.signal)).kind, "termination_unconfirmed");
    assert.equal(job.calls.at(-1)?.signal?.aborted, true);
    assert.equal(job.stops(), 1);
  });
  test("a truncated or invalid frame never completes as a clean exec", async () => {
    const reserved = frame(1, "text");
    reserved[2] = 1;
    for (const wire of [reserved, frame(3, "error"), frame(1, "x").subarray(0, 7), frame(2, "x").subarray(0, 8)]) {
      const job = execution(bytes(wire));
      assert.equal(failure(await job.run()).kind, "io");
      assert.deepEqual(job.output, []);
    }
  });
  test("abort closes the stream without releasing a pending tail or polling for success", async () => {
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
    assert.equal(failure(await job.run(clean, controller.signal)).kind, "io");
    assert.equal(closed, true);
    assert.deepEqual(job.output, []);
    assert.equal(job.stops(), 1);
    assert.equal(job.calls.length, 1);
  });
  test("clean prefixes stream before EOF and each channel flushes its own rescanned tail", async () => {
    const windows: string[] = [];
    const job = execution(source());
    async function* source() {
      yield frame(1, "hello");
      assert.equal(job.text("stdout"), "he");
      yield frame(2, "abc");
      yield frame(1, "!");
    }
    assert.deepEqual(
      await job.run({
        ...clean,
        scan: (window) => {
          windows.push(Buffer.from(window).toString());
          return { kind: "clean" };
        },
      }),
      { ok: true, value: 17 },
    );
    assert.equal(job.text("stdout"), "hello!");
    assert.equal(job.text("stderr"), "abc");
    assert.deepEqual(windows.slice(0, 3), ["hello", "abc", "llo!"]);
    assert.deepEqual(windows.slice(3).sort(), ["abc", "lo!"]);
  });
  test("an interleaved split token blocks both channels and terminates before reporting the match", async () => {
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
    assert.deepEqual(error, { kind: "output_secret_blocked", id: "box", encoding: "raw" });
    assert.deepEqual(events, [{ containerId: "box", stream: "stderr", encoding: "raw" }]);
    assert.equal(job.text("stderr"), "saf");
    assert.equal(job.text("stdout"), "");
    assert.equal(job.stops(), 1);
  });
  test("unavailable, throwing and invalid scanners never release unverified output or private reasons", async () => {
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
      assert.equal(error.kind, "scan_unavailable");
      assert.ok(!JSON.stringify(error).includes("canary"));
      assert.deepEqual(job.output, []);
      if (job.calls.length) assert.equal(job.stops(), 1);
    }
  });
  test("replacing a scanner after dispatch cannot release a token", async () => {
    const job = execution(bytes(frame(1, "secret")));
    const scanner: OutputScanner = { ...clean, scan: () => ({ kind: "blocked", matchIndexes: [0], encoding: "raw" }) };
    const result = job.run(scanner);
    scanner.scan = clean.scan;
    assert.equal(failure(await result).kind, "output_secret_blocked");
    assert.deepEqual(job.output, []);
  });
  test("a failing observer cannot mask a block or expose private diagnostics", async () => {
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
      onOutput: () => assert.fail("blocked"),
      terminate: async () => ({ ok: true, value: { terminated: true, method: "container_stop" } }),
    });
    assert.equal(failure(result).kind, "output_secret_blocked");
    assert.equal(events.length, 1);
    assert.doesNotMatch(JSON.stringify({ result, events }), /canary|password/);
  });
  test("a failed final scan with unconfirmed termination must bar retry", async () => {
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
    assert.equal(failure(result).kind, "termination_unconfirmed");
    assert.equal(job.stops(), 1);
    assert.deepEqual(job.output, []);
  });
});

describe("daemon answers", () => {
  test("the daemon's own text never reaches health or an error", async () => {
    const said = () => reply({ message: "bad TOKEN=pass12" }, 500);
    const health = await fixture({ "GET /version": said }).engine.health();
    assert.deepEqual(health, { status: "unavailable", reason: "Docker request failed" });
    for (const operation of ["start", "kill"] as const) {
      const error = JSON.stringify(failure(await docker.daemonAnswer(operation, "id", said())));
      assert.match(error, /500/);
      assert.doesNotMatch(error, /pass12/);
    }
  });
  test("an already satisfied start or stop is idempotent, other redirects are errors", async () => {
    for (const operation of ["start", "stop"] as const)
      assert.ok((await docker.daemonAnswer(operation, "id", reply(null, 304))).ok);
    assert.equal(failure(await docker.daemonAnswer("kill", "id", reply(null, 304))).kind, "io");
  });
  test("container create 404 identifies the missing image", async () => {
    assert.deepEqual(failure(await docker.daemonAnswer("createContainer", image, reply({}, 404))), {
      kind: "image_not_found",
      image,
    });
  });
  test("state, name, attachment, capability and absence errors require distinct recovery", async () => {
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
      assert.equal(failure(await docker.daemonAnswer(operation, "id", reply(null, status))).kind, kind, operation);
  });
});
