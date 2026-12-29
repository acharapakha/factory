import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { closeAll } from "../apps/worker/src/bindings/closing.ts";
import { openRepositories } from "../packages/platform-db/src/index.ts";

// PostgreSQL's messages "authentication ok" and "ready for query".
const WELCOME = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]);

describe("worker closing", () => {
  // Why: the pool waits for the answer to an open query. From a database that hangs none comes, and the owner would never
  // read why the worker failed. A normal stop may wait: nothing has failed, and the supervisor has a limit of its own.
  describe("", () => {
    let asked: PromiseWithResolvers<void>;
    let server: ReturnType<typeof createServer>;
    let sockets: Socket[];
    let closing: Promise<void> | undefined;
    beforeEach(async () => {
      asked = Promise.withResolvers<void>();
      sockets = [];
      server = createServer((socket) => {
        sockets.push(socket.on("error", () => {}));
        socket.once("data", () => {
          socket.write(WELCOME);
          socket.once("data", () => asked.resolve());
        });
      }).listen(0, "127.0.0.1");
      await once(server, "listening");
    });
    const hangUp = () => {
      closing ??= new Promise<void>((resolve, reject) => {
        if (!server?.listening) {
          resolve();
          return;
        }
        server.close((error) => (error ? reject(error) : resolve()));
        for (const socket of sockets) socket.destroy();
      });
      return closing;
    };
    afterEach(async () => {
      try {
        jest.useRealTimers();
      } finally {
        await hangUp();
      }
    });

    it("after a failure a database that doesn't answer can't hold the worker", async () => {
      const { port } = server.address() as AddressInfo;
      const login = { host: "127.0.0.1", port, database: "factory", password: { revealText: () => "unused" } };
      const store = openRepositories({ ...login, max: 1, ready: { open: true } });
      const actor = { instanceId: "local", kind: "service", actorId: "worker" } as const;
      const project = "11111111-aaaa-4111-8111-111111111111";
      const query = store.resolveScope(actor, project).catch(() => {});
      await asked.promise;

      jest.useFakeTimers();
      const closed: string[] = [];
      const watch = (name: string, closing: Promise<void>) => closing.then(() => void closed.push(name));
      const failed = watch("failed", closeAll([store.close], true));
      // The pool closes only once, so the normal stop waits for the query itself.
      const normal = watch("normal", closeAll([() => query], false));
      jest.advanceTimersByTime(4_999);
      await new Promise(setImmediate);
      expect(closed).toStrictEqual([]);
      jest.advanceTimersByTime(1);
      await failed;
      jest.advanceTimersByTime(60_000);
      await new Promise(setImmediate);
      expect(closed).toStrictEqual(["failed"]);
      await hangUp();
      await normal;
    }, 10_000);
  });

  // Why: a step that fails, also at once, must neither replace the reason of the failure nor skip the steps after it.
  it("everything is closed, the last opened first, though steps fail", async () => {
    const closed: string[] = [];
    const step = (name: string, fail?: () => Promise<never>) => () => {
      closed.push(name);
      return fail?.() ?? Promise.resolve();
    };
    const atOnce = step("third", () => {
      throw new Error("at once");
    });
    const later = step("second", () => Promise.reject(new Error("later")));
    await closeAll([step("first"), later, atOnce, step("fourth")], true);
    expect(closed).toStrictEqual(["fourth", "third", "second", "first"]);
  });
});
