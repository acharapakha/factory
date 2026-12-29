import { expect, onTestFinished, test } from "bun:test";
import { once } from "node:events";
import { type AddressInfo, createServer, type Server } from "node:net";
import { migrationPlan } from "../src/migrate.ts";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

/** Answers the start message with an error of this SQLSTATE, as PostgreSQL does, and hangs up. */
async function refusing(code: string) {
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
  onTestFinished(() => void server.close());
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
  expect(await run(port)).toBe("unreachable");
});

test("names a refused login", async () => {
  for (const code of ["28P01", "28000"]) expect(await run(await refusing(code))).toBe("refused login");
});

// Only the named causes get a name of their own.
test("stops without a name on any other refusal", async () => {
  expect(await run(await refusing("53300"))).toBe("stopped");
});
