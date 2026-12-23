import assert from "node:assert/strict";
import { once } from "node:events";
import { type AddressInfo, createServer, type Server } from "node:net";
import { type TestContext, test } from "node:test";
import { migrationPlan } from "../src/migrate.ts";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

/** Answers the start message with an error of this SQLSTATE, as PostgreSQL does, and hangs up. */
async function refusing(t: TestContext, code: string) {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      const fields = Buffer.from(`SFATAL\0VFATAL\0C${code}\0Mserver-canary\0\0`);
      const head = Buffer.alloc(5);
      head.write("E");
      head.writeInt32BE(fields.length + 4, 1);
      socket.end(Buffer.concat([head, fields]));
    });
  });
  t.after(() => void server.close());
  return listen(server);
}

const run = (port: number) =>
  migrationPlan().run({
    host: "127.0.0.1",
    port,
    database: "factory",
    password: () => ({ revealText: () => "password-canary" }),
  });

test("names a database that can't be reached", async () => {
  const server = createServer();
  const port = await listen(server);
  server.close();
  await once(server, "close");
  assert.equal(await run(port), "unreachable");
});

test("names a refused login", async (t) => {
  for (const code of ["28P01", "28000"]) assert.equal(await run(await refusing(t, code)), "refused login");
});

// Only the named causes get a name of their own.
test("stops without a name on any other refusal", async (t) => {
  assert.equal(await run(await refusing(t, "53300")), "stopped");
});
