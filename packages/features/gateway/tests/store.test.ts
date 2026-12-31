import { afterEach, describe, expect, it } from "bun:test";
import { createServer, type Server } from "node:net";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { gatewayStore } from "../src/api/index.ts";

let server: Server | undefined;
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

/** A database that refuses every new connection the way PostgreSQL does when all its slots are taken. */
async function fullDatabase(message: string) {
  const fields = Buffer.from(`SFATAL\0C53300\0M${message}\0\0`);
  const refusal = Buffer.alloc(5 + fields.length);
  refusal.write("E");
  refusal.writeInt32BE(4 + fields.length, 1);
  fields.copy(refusal, 5);
  server = createServer((socket) => socket.once("data", () => socket.end(refusal)));
  await new Promise<void>((done) => server?.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  return address.port;
}

describe("gateway store without a database", () => {
  // Without the kind in the log, a full database looks like any other outage.
  it("refuses the call and logs the kind of the error, not its message", async () => {
    const port = await fullDatabase("canary-value");
    const db = openRepositories({
      host: "127.0.0.1",
      port,
      database: "factory",
      password: { revealText: () => "canary-password" } as never,
      max: 1,
      ready: { open: true },
    });
    const lines: string[] = [];
    const principal = { instanceId: "local", actorId: "gateway", kind: "service" } as const;
    const store = gatewayStore({ db, principal, servingBuild: "test", log: (line) => lines.push(line) });
    try {
      const answer = await store.admit(digestBytes(Buffer.from("token")), AbortSignal.timeout(10_000));
      expect(answer).toStrictEqual({ ok: false, error: "POLICY_STORE_UNAVAILABLE" });
      expect(lines).toStrictEqual(["A tool call got POLICY_STORE_UNAVAILABLE. The kind of error: 53300"]);
    } finally {
      await db.close();
    }
  });
});
