import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { dockerEngine, type EngineTransport, httpTransport } from "@acharapakha/factory-connectors/container-docker";

const timeoutMs = 400;
describe("transport", () => {
  let server: ReturnType<typeof createServer>;
  const upgraded: Duplex[] = [];
  beforeEach(() => {
    jest.useFakeTimers();
    server = createServer();
  });
  afterEach(async () => {
    try {
      for (const socket of upgraded.splice(0).reverse()) socket.destroy();
    } finally {
      try {
        server.closeAllConnections();
        if (server.listening) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => {
              if (error) reject(error);
              else resolve();
            });
          });
        }
      } finally {
        jest.useRealTimers();
      }
    }
  });

  async function daemon(handle: RequestListener, transport: EngineTransport = httpTransport) {
    const socketPath = join(tmpdir(), randomUUID());
    server.on("request", handle);
    server.listen(socketPath);
    await once(server, "listening");
    const engine = dockerEngine({ socketPath, timeoutMs, transport });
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
    it(`health times out on stalled version ${phase}`, async () => {
      let path: string | undefined;
      const started = Promise.withResolvers<void>();
      const { engine } = await daemon((req, res) => {
        path = req.url;
        if (phase === "body") res.write("{");
        started.resolve();
      });
      const pending = engine.health();
      await started.promise;
      jest.advanceTimersByTime(timeoutMs);
      expect(await pending).toStrictEqual({ status: "unavailable", reason: "timeout" });
      expect(path).toBe("/version");
    });

    // The body of a started exec is its output, which has no deadline, so only its headers can stall.
    for (const operation of phase === "headers" ? ["startExec", "inspectExec"] : ["inspectExec"]) {
      it(`${operation} times out on stalled ${phase} and stops the container`, async () => {
        let path: string | undefined;
        const started = Promise.withResolvers<void>();
        const job = await daemon((req, res) => {
          path = req.url;
          if (operation === "inspectExec" && req.url === "/exec/job/start") return res.end();
          if (phase === "body") res.write("{");
          started.resolve();
        });
        const pending = job.run();
        await started.promise;
        jest.advanceTimersByTime(timeoutMs);
        const result = await pending;
        expect(path).toBe(operation === "startExec" ? "/exec/job/start" : "/exec/job/json");
        expect(result).toStrictEqual({ ok: false, error: { kind: "timeout", operation, timeoutMs } });
        expect(job.stops()).toBe(1);
      });
    }
  }

  for (const status of [101, 200]) {
    for (const action of ["abort", "finish"]) {
      it(`a ${status} exec stream can ${action} after the start deadline`, async () => {
        const controller = new AbortController();
        const started = Promise.withResolvers<void>();
        let stream: { end(): void } | undefined;
        const job = await daemon(
          (req, res) => {
            if (req.url === "/exec/job/start") {
              res.flushHeaders();
              stream = res;
            } else res.end(JSON.stringify({ ID: "job", ContainerID: "box", Pid: 42, Running: false, ExitCode: 7 }));
          },
          async (request) => {
            const response = await httpTransport(request);
            if (request.path === "/exec/job/start") started.resolve();
            return response;
          },
        );
        if (status === 101) {
          job.server.on("upgrade", (_req, socket) => {
            socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n");
            stream = socket;
            upgraded.push(socket);
          });
        }
        const pending = job.run(action === "abort" ? controller.signal : undefined);
        await started.promise;
        await jest.advanceTimersByTimeAsync(0);
        jest.advanceTimersByTime(timeoutMs * 2);
        if (!stream) expect.unreachable();
        if (action === "abort") controller.abort();
        else stream.end();
        const result = await pending;
        if (action === "abort") {
          expect(controller.signal.aborted).toBeTruthy();
          expect(result).toMatchObject({ ok: false, error: { kind: "io" } });
          expect(job.stops()).toBe(1);
        } else {
          expect(result).toStrictEqual({ ok: true, value: 7 });
          expect(job.stops()).toBe(0);
        }
      });
    }
  }
});
