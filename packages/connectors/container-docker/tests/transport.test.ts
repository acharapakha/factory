import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { dockerEngine } from "@acharapakha/factory-connectors/container-docker";

// Long enough for a busy machine to connect first.
const timeoutMs = 400;
async function daemon(t: TestContext, handle: RequestListener) {
  const socketPath = join(tmpdir(), randomUUID());
  const server = createServer(handle);
  server.setTimeout(5000);
  server.listen(socketPath);
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const engine = dockerEngine({ socketPath, timeoutMs });
  let stops = 0;
  const run = (signal?: AbortSignal) =>
    engine.execStream({
      id: "job",
      containerId: "box",
      ...(signal && { signal }),
      onOutput: () => {},
      terminate: async () => {
        stops++;
        return { ok: true, value: { terminated: true, method: "container_stop" } };
      },
    });
  return { engine, server, run, stops: () => stops };
}

for (const phase of ["headers", "body"]) {
  test(`health times out on stalled version ${phase}`, async (t) => {
    let path: string | undefined;
    const { engine } = await daemon(t, (req, res) => {
      path = req.url;
      if (phase === "body") res.write("{");
    });
    assert.deepEqual(await engine.health(), { status: "unavailable", reason: "timeout" });
    assert.equal(path, "/version");
  });

  // The body of a started exec is its output, which has no deadline, so only its headers can stall.
  for (const operation of phase === "headers" ? ["startExec", "inspectExec"] : ["inspectExec"]) {
    test(`${operation} times out on stalled ${phase} and stops the container`, async (t) => {
      let path: string | undefined;
      const job = await daemon(t, (req, res) => {
        path = req.url;
        if (operation === "inspectExec" && req.url === "/exec/job/start") return res.end();
        if (phase === "body") res.write("{");
      });
      const result = await job.run();
      assert.equal(path, operation === "startExec" ? "/exec/job/start" : "/exec/job/json");
      assert.deepEqual(result, { ok: false, error: { kind: "timeout", operation, timeoutMs } });
      assert.equal(job.stops(), 1);
    });
  }
}

for (const status of [101, 200]) {
  for (const action of ["abort", "finish"]) {
    test(`a ${status} exec stream can ${action} after the start deadline`, { timeout: 10_000 }, async (t) => {
      const controller = new AbortController();
      const finish = (stream: { end(): void }) => {
        setTimeout(() => (action === "abort" ? controller.abort() : stream.end()), timeoutMs * 2);
      };
      const job = await daemon(t, (req, res) => {
        if (req.url === "/exec/job/start") {
          res.flushHeaders();
          finish(res);
        } else res.end(JSON.stringify({ ID: "job", ContainerID: "box", Pid: 42, Running: false, ExitCode: 7 }));
      });
      if (status === 101) {
        job.server.on("upgrade", (_req, socket) => {
          socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n");
          finish(socket);
          t.after(() => {
            socket.destroy();
          });
        });
      }
      const result = await job.run(action === "abort" ? controller.signal : undefined);
      if (action === "abort") {
        assert.ok(controller.signal.aborted);
        assert.partialDeepStrictEqual(result, { ok: false, error: { kind: "io" } });
        assert.equal(job.stops(), 1);
      } else {
        assert.deepEqual(result, { ok: true, value: 7 });
        assert.equal(job.stops(), 0);
      }
    });
  }
}
