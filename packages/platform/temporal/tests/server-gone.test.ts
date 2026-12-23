// The start of a worker against a Temporal server that isn't ready or is gone. A small gRPC server stands in for it.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { connectProject, runWorkers } from "../src/index.ts";

const projectId = "11111111-aaaa-4111-8111-111111111111" as ProjectId;

/** Answers every call with an empty message, and never answers the one that makes a build current. */
async function server(t: TestContext) {
  const sessions = new Set<ServerHttp2Session>();
  const http = createServer();
  http.on("session", (session) => sessions.add(session));
  http.on("stream", (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => {
    stream.on("error", () => {});
    if (String(headers[":path"]).endsWith("/SetWorkerDeploymentCurrentVersion")) return;
    stream.respond({ ":status": 200, "content-type": "application/grpc" }, { waitForTrailers: true });
    stream.on("wantTrailers", () => stream.sendTrailers({ "grpc-status": "0" }));
    stream.end(Buffer.alloc(5));
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => {
    http.close();
    for (const session of sessions) session.destroy();
  });
  return `127.0.0.1:${(http.address() as AddressInfo).port}`;
}

// Why: Temporal can take the call and not answer while its own parts look for each other. The owner then saw nothing.
test("a server that never takes the build ends the start, and the reason says what to do", {
  timeout: 10_000,
}, async (t) => {
  const { serveBuild, close } = await connectProject(await server(t), projectId);
  t.after(close);
  const start = serveBuild("build", new AbortController().signal, 1_000);
  await assert.rejects(start, /Temporal isn't ready.* after 1 s.*pnpm stack:logs temporal.*pnpm stack:down/);
});

// Why: the SDK's worker waits without end for a server that is gone, and that held back the reason for the failed start.
test("a failed start gives its reason, though a worker doesn't stop", { timeout: 10_000 }, async (t) => {
  const address = await server(t);
  const activity = implementActivity("session.teardown.v1", async ({ sessionId }) => ({
    sessionId,
    disposition: "removed",
  }));
  const asked = Promise.withResolvers<void>();
  const workerFactory = async () => ({ run: () => new Promise<void>(() => {}), shutdown: () => asked.resolve() });
  const registrations = [{ role: "host", projectId, hostId: "h1", activities: [activity] }] as const;
  const running = runWorkers(address, { registrations, workerFactory }, () => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    throw new Error("the start failed");
  });
  const ended = assert.rejects(running, /the start failed/);
  await asked.promise;
  t.mock.timers.tick(10_000);
  await ended;
});
