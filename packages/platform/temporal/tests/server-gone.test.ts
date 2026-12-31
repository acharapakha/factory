// The start of a worker against a Temporal server that isn't ready or is gone. A small gRPC server stands in for it.

import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from "bun:test";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { connectProject, createWorkers, inspectTemporal, runWorkers } from "@acharapakha/factory-platform/temporal";
import { Connection } from "@temporalio/client";

const projectId = "11111111-aaaa-4111-8111-111111111111" as ProjectId;
const otherProjectId = "22222222-bbbb-4222-8222-222222222222" as ProjectId;

const BUSY = "8";

/** Answers every call with an empty message. The one that makes a build current gets `status`, or no answer. */
async function server() {
  let status: string | undefined;
  const sessions = new Set<ServerHttp2Session>();
  const calls: string[] = [];
  const asked: ServerHttp2Stream[] = [];
  const first = Promise.withResolvers<ServerHttp2Stream>();
  const http = createServer();
  http.on("session", (session) => sessions.add(session));
  http.on("stream", (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => {
    calls.push(String(headers[":path"]));
    stream.on("error", () => {});
    const type = { ":status": 200, "content-type": "application/grpc" };
    if (String(headers[":path"]).endsWith("/SetWorkerDeploymentCurrentVersion")) {
      asked.push(stream);
      first.resolve(stream);
      if (status !== undefined) stream.respond({ ...type, "grpc-status": status }, { endStream: true });
      return;
    }
    stream.respond(type, { waitForTrailers: true });
    stream.on("wantTrailers", () => stream.sendTrailers({ "grpc-status": "0" }));
    stream.end(Buffer.alloc(5));
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  return {
    address: `127.0.0.1:${(http.address() as AddressInfo).port}`,
    calls,
    asked,
    first: first.promise,
    respondWith(code: string) {
      status = code;
    },
    close() {
      http.close();
      for (const session of sessions) session.destroy();
    },
  };
}

function timeout(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

const activity = implementActivity("session.teardown.v1", async ({ sessionId }) => ({
  sessionId,
  disposition: "removed",
}));
const host = { role: "host", projectId, activities: [activity] } as const;
const registrations = [
  { ...host, hostId: "h1" },
  { ...host, hostId: "h2" },
];

/** Two workers: `run` is the first one's, and the second never stops. `asked` settles when it is asked to. */
function workers(run: () => Promise<void>) {
  const asked = Promise.withResolvers<void>();
  const queue = [
    { run, shutdown() {} },
    { run: () => new Promise<void>(() => {}), shutdown: () => asked.resolve() },
  ];
  return { workerFactory: async () => queue.shift() ?? expect.unreachable("too many workers"), asked: asked.promise };
}

/** The reason comes when the ten seconds are over, and not before: work that still runs may use them. */
async function endsAtLimit(running: Promise<void>, asked: Promise<void>, reason: RegExp) {
  let over = false;
  const ended = expect(running)
    .rejects.toMatchObject(reason)
    .finally(() => {
      over = true;
    });
  await asked;
  jest.advanceTimersByTime(9_999);
  await new Promise(setImmediate);
  expect(over).toBe(false);
  jest.advanceTimersByTime(1);
  await ended;
}

describe("server gone", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    try {
      for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    } finally {
      jest.useRealTimers();
    }
  });

  it("a trial denies eager tasks and keeps workflow and activity polls waiting until cancelled", async () => {
    const control = implementActivity("pipeline.recordTransition.v1", async () => expect.unreachable());
    await createWorkers({
      held: true,
      registrations: [{ role: "control", projectId, workflowBundle: { code: "// bundle" }, activities: [control] }],
      async workerFactory({ tuner, taskQueue }) {
        if (!tuner || !("workflowTaskSlotSupplier" in tuner)) expect.unreachable();
        const suppliers = [
          ["workflow", tuner.workflowTaskSlotSupplier],
          ["activity", tuner.activityTaskSlotSupplier],
        ] as const;
        for (const [slotType, slots] of suppliers) {
          if (slots.type !== "custom") expect.unreachable();
          const context = { slotType, taskQueue, workerIdentity: "worker", workerBuildId: "build", isSticky: false };
          expect(slots.tryReserveSlot(context)).toBeNull();
          const stop = new AbortController();
          const permit = slots.reserveSlot(context, stop.signal);
          await new Promise(setImmediate);
          stop.abort();
          await expect(permit).rejects.toBe(stop.signal.reason);
        }
        return { run: async () => {}, shutdown() {} };
      },
    });
  });

  it("a new build moves only running pinned workflows to automatic upgrades", async () => {
    const execution = { workflowId: "ticket-of-an-earlier-build", runId: "earlier-run" };
    const register = jest.fn(async () => ({}));
    const list = jest.fn(async () => ({ executions: [{ execution }] }));
    const move = jest.fn(async () => ({}));
    const connect = spyOn(Connection, "connect").mockResolvedValue({
      workflowService: {
        setWorkerDeploymentCurrentVersion: register,
        listWorkflowExecutions: list,
        updateWorkflowExecutionOptions: move,
      },
      withAbortSignal: (_: AbortSignal, call: () => Promise<unknown>) => call(),
      close: async () => {},
    } as unknown as Connection);
    cleanups.push(() => connect.mockRestore());
    const connection = await connectProject("unused", projectId);
    cleanups.push(() => void connection.close());
    await connection.serveBuild("build", new AbortController().signal);
    const namespace = `proj-${projectId}`;
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ namespace, buildId: "build" }));
    expect(list).toHaveBeenCalledWith({
      namespace,
      query: "ExecutionStatus = 'Running' AND TemporalWorkflowVersioningBehavior = 'Pinned'",
    });
    expect(move).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledWith(
      expect.objectContaining({
        namespace,
        workflowExecution: execution,
        workflowExecutionOptions: { versioningOverride: { autoUpgrade: true } },
        updateMask: { paths: ["versioning_override"] },
      }),
    );
  });

  describe("", () => {
    let peer: Awaited<ReturnType<typeof server>>;
    let connection: Awaited<ReturnType<typeof connectProject>> | undefined;
    beforeEach(async () => {
      peer = await server();
    });
    afterEach(async () => {
      const opened = connection;
      connection = undefined;
      try {
        await opened?.close();
      } finally {
        peer?.close();
      }
    });

    async function project(address: string, clock?: Parameters<typeof connectProject>[2]) {
      connection = await connectProject(address, projectId, clock);
      return connection.serveBuild;
    }

    // Why: Temporal can take the call and not answer while its own parts look for each other. The owner then saw nothing.
    it("a server that never takes the build ends the start at its limit, and the reason says what to do", async () => {
      const { address, asked, first } = peer;
      const serveBuild = await project(address, { timeout, retry: async () => {} });
      jest.useFakeTimers();
      let ended = false;
      const start = serveBuild("build", new AbortController().signal, 1_000).finally(() => {
        ended = true;
      });
      const result = expect(start).rejects.toThrow(
        /Temporal isn't ready.* after 1 s.*pnpm stack:logs temporal.*pnpm stack:down/,
      );
      await first;
      jest.advanceTimersByTime(999);
      await new Promise(setImmediate);
      expect(ended).toBe(false);
      jest.advanceTimersByTime(1);
      await result;
      expect(asked.length).toBe(1);
    });

    // Why: the SDK's own retry waits more than a second for a busy server, whatever the limit is. When the connection is
    // closed meanwhile, that retry ends the process with an error of its own.
    it("the limit also ends the wait between two tries", async () => {
      const { address, asked } = peer;
      peer.respondWith(BUSY);
      const waiting = Promise.withResolvers<void>();
      const serveBuild = await project(address, {
        timeout,
        retry: (signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
            waiting.resolve();
          }),
      });
      jest.useFakeTimers();
      const result = expect(serveBuild("build", new AbortController().signal, 300)).rejects.toThrow(
        /Temporal isn't ready/,
      );
      await waiting.promise;
      jest.advanceTimersByTime(300);
      await result;
      expect(asked.length).toBe(1);
    });

    // Why: a worker that was asked to stop must not make its build the one that new workflows start on.
    it("a stop ends the call, and after it none is made", async () => {
      const { address, asked, first } = peer;
      const serveBuild = await project(address);
      const stop = new AbortController();
      const ended = expect(serveBuild("build", stop.signal)).rejects.toMatchObject({ name: "AbortError" });
      const stream = await first;
      const cancelled = once(stream, "close");
      stop.abort();
      await ended;
      await cancelled;
      await expect(serveBuild("build", stop.signal)).rejects.toMatchObject({ name: "AbortError" });
      expect(asked.length).toBe(1);
    });

    it("a held worker connects and stops on SIGTERM without polling even once", async () => {
      const ready = Promise.withResolvers<void>();
      const running = runWorkers(peer.address, { registrations, held: true }, ready.resolve);
      await Promise.race([ready.promise, running]);
      await new Promise(setImmediate);
      process.emit("SIGTERM", "SIGTERM");
      await running;
      expect(peer.calls.some((path) => path.endsWith("/GetSystemInfo"))).toBe(true);
      expect(peer.calls.filter((path) => path.includes("/Poll"))).toEqual([]);
    });

    // Why: the SDK's worker waits without end for a server that is gone, and that held back the reason for the failed start.
    it("a failed start gives its reason, though a worker doesn't stop", async () => {
      const { address } = peer;
      const { workerFactory, asked } = workers(async () => {});
      const running = runWorkers(address, { registrations, workerFactory }, () => {
        jest.useFakeTimers();
        throw new Error("the start failed");
      });
      await endsAtLimit(running, asked, /the start failed/);
    });

    // Why: what a worker says while it stops is a result of the first failure, and doesn't tell the owner what to do.
    it("the first failure is the reason, though a worker fails while it stops", async () => {
      const { address } = peer;
      const workerFactory = async () => {
        const failed = Promise.withResolvers<void>();
        return { run: () => failed.promise, shutdown: () => failed.reject(new Error("the worker failed, too")) };
      };
      const running = runWorkers(address, { registrations, workerFactory }, () => {
        throw new Error("the start failed");
      });
      await expect(running).rejects.toThrow(/the start failed/);
    });

    // Why: the others can't stop either when the server is gone, and nobody would learn that one worker had failed.
    it("a failed worker gives its reason, though another doesn't stop", async () => {
      const { address } = peer;
      const failed = Promise.withResolvers<void>();
      const { workerFactory, asked } = workers(() => failed.promise);
      const running = runWorkers(address, { registrations, workerFactory }, () => {
        jest.useFakeTimers();
        failed.reject(new Error("the worker failed"));
      });
      await endsAtLimit(running, asked, /the worker failed/);
    });

    // Why: activities that run at a normal stop may take longer than ten seconds, and nothing has failed.
    it("a normal stop has no limit", async () => {
      const { address } = peer;
      const done = Promise.withResolvers<void>();
      const ready = Promise.withResolvers<void>();
      const workerFactory = async () => ({ run: () => done.promise, shutdown() {} });
      let over = false;
      const running = runWorkers(address, { registrations, workerFactory }, () => {
        jest.useFakeTimers();
        ready.resolve();
      }).finally(() => {
        over = true;
      });
      await ready.promise;
      jest.advanceTimersByTime(60_000);
      await new Promise(setImmediate);
      expect(over).toBe(false);
      done.resolve();
      await running;
    });
  });

  // Why: local recovery and backup checks open a short-lived connection per pass; it must use only read-only RPCs and close on exit.
  it("inspectTemporal inspects multiple projects over one read-only connection and closes it", async () => {
    const field = (number: number, value: string | Buffer) =>
      Buffer.concat([Buffer.from([number * 8 + 2, Buffer.byteLength(value)]), Buffer.from(value)]);
    const frame = (payload: Buffer) => {
      const header = Buffer.alloc(5);
      header.writeUInt32BE(payload.length, 1);
      return Buffer.concat([header, payload]);
    };
    const registeredNamespace = frame(field(1, Buffer.from([0x10, 0x01])));
    const detailType = "type.googleapis.com/temporal.api.errordetails.v1.NamespaceNotFoundFailure";
    const namespaceGoneDetails = Buffer.concat([
      Buffer.from([0x08, 0x05]),
      field(3, Buffer.concat([field(1, detailType), field(2, field(1, `proj-${otherProjectId}`))])),
    ]).toString("base64");

    const sessions = new Set<ServerHttp2Session>();
    const paths: string[] = [];
    const http = createServer();
    http.on("session", (session) => sessions.add(session));
    http.on("stream", (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => {
      stream.on("error", () => {});
      const path = String(headers[":path"]);
      paths.push(path);
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("end", () => {
        const body = Buffer.concat(chunks);
        const type = { ":status": 200, "content-type": "application/grpc" };
        if (path.endsWith("/DescribeNamespace") && body.includes(`proj-${otherProjectId}`)) {
          stream.respond(
            { ...type, "grpc-status": "5", "grpc-status-details-bin": namespaceGoneDetails },
            { endStream: true },
          );
          return;
        }
        stream.respond(type, { waitForTrailers: true });
        stream.on("wantTrailers", () => stream.sendTrailers({ "grpc-status": "0" }));
        stream.end(path.endsWith("/DescribeNamespace") ? registeredNamespace : Buffer.alloc(5));
      });
    });
    http.listen(0, "127.0.0.1");
    cleanups.push(() => {
      http.close();
      for (const session of sessions) session.destroy();
    });
    await once(http, "listening");
    const address = `127.0.0.1:${(http.address() as AddressInfo).port}`;

    const results = await inspectTemporal(address, [{ projectId }, { projectId: otherProjectId }]);
    expect(results).toStrictEqual([
      { projectId, namespace: `proj-${projectId}`, state: "registered", running: [], workflows: [] },
      { projectId: otherProjectId, namespace: `proj-${otherProjectId}`, state: "missing_namespace" },
    ]);
    expect(paths).toStrictEqual([
      "/temporal.api.workflowservice.v1.WorkflowService/GetSystemInfo",
      "/temporal.api.workflowservice.v1.WorkflowService/DescribeNamespace",
      "/temporal.api.workflowservice.v1.WorkflowService/ListWorkflowExecutions",
      "/temporal.api.workflowservice.v1.WorkflowService/DescribeNamespace",
    ]);
    expect(sessions.size).toBe(1);
    await Promise.all([...sessions].map((session) => (session.closed ? Promise.resolve() : once(session, "close"))));
  });
});
