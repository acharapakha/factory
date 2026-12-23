import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

const message = (origin: string) =>
  `Nothing answers at ${origin}. If the factory is stopped, start it with "pnpm factory:up" in the repository's folder. If it runs, check FACTORY_API_URL.`;

async function listen(onConnection: (socket: Socket) => void) {
  const server = createServer(onConnection).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, port: (server.address() as AddressInfo).port };
}

/** A port that was free a moment ago, with nothing listening on it. */
async function closedPort(): Promise<number> {
  const { server, port } = await listen(() => {});
  server.close();
  await once(server, "close");
  return port;
}

async function factory(t: TestContext, url: string, args: readonly string[], nodeArgs: readonly string[] = []) {
  const env = await factoryEnvironment(t, url);
  return new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [...nodeArgs, MAIN, ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
      resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
    );
  });
}

const COMMANDS = [
  ["status", "item-1"],
  ["start", "ticket-1"],
];

async function assertUnreachable(t: TestContext, url: string, origin: string, nodeArgs: readonly string[] = []) {
  for (const args of COMMANDS) {
    assert.deepEqual(await factory(t, url, args, nodeArgs), {
      status: 1,
      stdout: "",
      stderr: `factory: refused: api_unreachable. ${message(origin)}\n`,
    });
    const json = await factory(t, url, [...args, "--json"], nodeArgs);
    assert.equal(json.status, 1);
    assert.equal(json.stdout, "");
    assert.deepEqual(JSON.parse(json.stderr), {
      status: "refused",
      code: "api_unreachable",
      message: message(origin),
    });
  }
}

// Why: the owner must be able to tell a stopped factory from a fault in it.
test("a refused connection names the address and says how to start the factory", async (t) => {
  const port = await closedPort();
  // localhost has one address or several, and each is refused.
  for (const host of ["127.0.0.1", "localhost"]) {
    await assertUnreachable(t, `http://${host}:${port}`, `http://${host}:${port}`);
  }
});

test("a host that is not found is unreachable too", async (t) => {
  // The lookup is replaced, so that the test asks no name server.
  const noHost = `import dns from "node:dns";
    dns.lookup = (host, options, done) => done(Object.assign(new Error("not found"), { code: "ENOTFOUND" }));`;
  await assertUnreachable(t, "https://factory.invalid", "https://factory.invalid", [
    "--import",
    `data:text/javascript,${encodeURIComponent(noHost)}`,
  ]);
});

// Why: any other part of the address may hold a secret.
test("only scheme, host and port of the address are printed", async (t) => {
  const origin = `http://127.0.0.1:${await closedPort()}`;
  await assertUnreachable(t, `${origin}/private-path`, origin);

  // The client refuses these before it connects, so they are not reported as unreachable.
  const host = origin.slice("http://".length);
  for (const url of [`http://private-user:private-password@${host}`, `${origin}/?key=private-query`]) {
    for (const args of COMMANDS) {
      for (const format of [[], ["--json"]]) {
        const run = await factory(t, url, [...args, ...format]);
        assert.equal(run.status, 1);
        assert.match(run.stderr, /request_failed/);
        assert.doesNotMatch(`${run.stdout}${run.stderr}`, /private-/);
      }
    }
  }
});

// Why: something did answer, so the factory must not be called stopped.
test("a connection that is dropped still gives request_failed", async (t) => {
  const { server, port } = await listen((socket) => socket.destroy());
  t.after(() => server.close());
  for (const args of COMMANDS) {
    const run = await factory(t, `http://127.0.0.1:${port}`, [...args, "--json"]);
    assert.equal(run.status, 1);
    assert.equal(JSON.parse(run.stderr).code, "request_failed");
  }
});
