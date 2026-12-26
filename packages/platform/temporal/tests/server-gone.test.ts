// The start of a worker against a Temporal server that isn't ready or is gone. A small gRPC server stands in for it.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { connectProject, inspectTemporal, runWorkers } from "../src/index.ts";

const projectId = "11111111-aaaa-4111-8111-111111111111" as ProjectId;
const otherProjectId = "22222222-bbbb-4222-8222-222222222222" as ProjectId;

const BUSY = "8";

/** Answers every call with an empty message. The one that makes a build current gets `status`, or no answer. */
async function server(t: TestContext, status?: string) {
  const sessions = new Set<ServerHttp2Session>();
  const asked: ServerHttp2Stream[] = [];
  const first = Promise.withResolvers<ServerHttp2Stream>();
  const http = createServer();
  http.on("session", (session) => sessions.add(session));
  http.on("stream", (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => {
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
  t.after(() => {
    http.close();
    for (const session of sessions) session.destroy();
  });
  return { address: `127.0.0.1:${(http.address() as AddressInfo).port}`, asked, first: first.promise };
}

async function project(t: TestContext, address: string) {
  const { serveBuild, close } = await connectProject(address, projectId);
  t.after(close);
  return serveBuild;
}

// Why: Temporal can take the call and not answer while its own parts look for each other. The owner then saw nothing.
test("a server that never takes the build ends the start at its limit, and the reason says what to do", {
  timeout: 10_000,
}, async (t) => {
  const { address, asked } = await server(t);
  const serveBuild = await project(t, address);
  const began = performance.now();
  const start = serveBuild("build", new AbortController().signal, 1_000);
  await assert.rejects(start, /Temporal isn't ready.* after 1 s.*pnpm stack:logs temporal.*pnpm stack:down/);
  const took = performance.now() - began;
  assert.ok(took > 900, `ended after ${took} ms`);
  assert.equal(asked.length, 1);
});

// Why: the SDK's own retry waits more than a second for a busy server, whatever the limit is. When the connection is
// closed meanwhile, that retry ends the process with an error of its own.
test("the limit also ends the wait between two tries", { timeout: 10_000 }, async (t) => {
  const { address, asked } = await server(t, BUSY);
  const serveBuild = await project(t, address);
  const began = performance.now();
  await assert.rejects(serveBuild("build", new AbortController().signal, 300), /Temporal isn't ready/);
  const took = performance.now() - began;
  assert.ok(took < 1_000, `ended after ${took} ms`);
  assert.equal(asked.length, 1);
});

// Why: a worker that was asked to stop must not make its build the one that new workflows start on.
test("a stop ends the call, and after it none is made", { timeout: 10_000 }, async (t) => {
  const { address, asked, first } = await server(t);
  const serveBuild = await project(t, address);
  const stop = new AbortController();
  const ended = assert.rejects(serveBuild("build", stop.signal), { name: "AbortError" });
  const stream = await first;
  const cancelled = once(stream, "close");
  stop.abort();
  await ended;
  await cancelled;
  await assert.rejects(serveBuild("build", stop.signal), { name: "AbortError" });
  assert.equal(asked.length, 1);
});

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
  return { workerFactory: async () => queue.shift() ?? assert.fail("too many workers"), asked: asked.promise };
}

/** The reason comes when the ten seconds are over, and not before: work that still runs may use them. */
async function endsAtLimit(t: TestContext, running: Promise<void>, asked: Promise<void>, reason: RegExp) {
  let over = false;
  const ended = assert.rejects(running, reason).finally(() => {
    over = true;
  });
  await asked;
  t.mock.timers.tick(9_999);
  await new Promise(setImmediate);
  assert.equal(over, false);
  t.mock.timers.tick(1);
  await ended;
}

// Why: the SDK's worker waits without end for a server that is gone, and that held back the reason for the failed start.
test("a failed start gives its reason, though a worker doesn't stop", { timeout: 10_000 }, async (t) => {
  const { address } = await server(t);
  const { workerFactory, asked } = workers(async () => {});
  const running = runWorkers(address, { registrations, workerFactory }, () => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    throw new Error("the start failed");
  });
  await endsAtLimit(t, running, asked, /the start failed/);
});

// Why: what a worker says while it stops is a result of the first failure, and doesn't tell the owner what to do.
test("the first failure is the reason, though a worker fails while it stops", { timeout: 10_000 }, async (t) => {
  const { address } = await server(t);
  const workerFactory = async () => {
    const failed = Promise.withResolvers<void>();
    return { run: () => failed.promise, shutdown: () => failed.reject(new Error("the worker failed, too")) };
  };
  const running = runWorkers(address, { registrations, workerFactory }, () => {
    throw new Error("the start failed");
  });
  await assert.rejects(running, /the start failed/);
});

// Why: the others can't stop either when the server is gone, and nobody would learn that one worker had failed.
test("a failed worker gives its reason, though another doesn't stop", { timeout: 10_000 }, async (t) => {
  const { address } = await server(t);
  const failed = Promise.withResolvers<void>();
  const { workerFactory, asked } = workers(() => failed.promise);
  const running = runWorkers(address, { registrations, workerFactory }, () => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    failed.reject(new Error("the worker failed"));
  });
  await endsAtLimit(t, running, asked, /the worker failed/);
});

// Why: activities that run at a normal stop may take longer than ten seconds, and nothing has failed.
test("a normal stop has no limit", { timeout: 10_000 }, async (t) => {
  const { address } = await server(t);
  const done = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const workerFactory = async () => ({ run: () => done.promise, shutdown() {} });
  let over = false;
  const running = runWorkers(address, { registrations, workerFactory }, () => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    ready.resolve();
  }).finally(() => {
    over = true;
  });
  await ready.promise;
  t.mock.timers.tick(60_000);
  await new Promise(setImmediate);
  assert.equal(over, false);
  done.resolve();
  await running;
});

// Why: local recovery and backup checks open a short-lived connection per pass; it must use only read-only RPCs and close on exit.
test("inspectTemporal inspects multiple projects over one read-only connection and closes it", {
  timeout: 10_000,
}, async (t) => {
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
  await once(http, "listening");
  t.after(() => {
    http.close();
    for (const session of sessions) session.destroy();
  });
  const address = `127.0.0.1:${(http.address() as AddressInfo).port}`;

  const results = await inspectTemporal(address, [{ projectId }, { projectId: otherProjectId }]);
  assert.deepEqual(results, [
    { projectId, namespace: `proj-${projectId}`, state: "registered", running: [], workflows: [] },
    { projectId: otherProjectId, namespace: `proj-${otherProjectId}`, state: "missing_namespace" },
  ]);
  assert.deepEqual(paths, [
    "/temporal.api.workflowservice.v1.WorkflowService/GetSystemInfo",
    "/temporal.api.workflowservice.v1.WorkflowService/DescribeNamespace",
    "/temporal.api.workflowservice.v1.WorkflowService/ListWorkflowExecutions",
    "/temporal.api.workflowservice.v1.WorkflowService/DescribeNamespace",
  ]);
  assert.equal(sessions.size, 1);
  await Promise.all([...sessions].map((session) => (session.closed ? Promise.resolve() : once(session, "close"))));
});
