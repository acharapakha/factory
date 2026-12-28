import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import "@acharapakha/factory-testkit/leftovers";

// Not spawnSync: the server that the program talks to runs in this process.
async function migrate(env: Record<string, string>, ...args: string[]) {
  const child = spawn(process.execPath, ["src/main.ts", ...args], {
    cwd: new URL("../", import.meta.url),
    env: { PGPASSWORD: "private-canary", ...env },
  });
  const [stdout, stderr, [status]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, "close")]);
  return { status, stdout, stderr };
}

/** The whole output, so no path, value or driver message can be in it. */
const stopped = (reason?: string) => ({
  status: 1,
  stdout: "",
  stderr: `Migration stopped.${reason ? ` ${reason}` : ""}\n`,
});

function secretsRoot(t: TestContext, password?: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "migrate-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  chmodSync(root, 0o700);
  if (password !== undefined) {
    const folder = join(root, "postgres");
    mkdirSync(folder);
    chmodSync(folder, 0o700);
    const file = join(folder, "factory_migrator");
    writeFileSync(file, password);
    chmodSync(file, 0o600);
  }
  return root;
}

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

const database = (root: string, port: number) => ({
  FACTORY_SECRETS_ROOT: root,
  PGHOST: "127.0.0.1",
  PGPORT: String(port),
  PGDATABASE: "factory",
});

// A missing credential must stop startup without falling back to ambient driver credentials or logging them.
test("says that the secrets folder can't be used", async (t) => {
  const open = secretsRoot(t);
  chmodSync(open, 0o755);
  for (const root of ["relative-canary", join(secretsRoot(t), "missing-canary"), open]) {
    assert.deepEqual(
      await migrate({ FACTORY_SECRETS_ROOT: root }),
      stopped("FACTORY_SECRETS_ROOT must be an absolute folder of this user with mode 0700, without links."),
    );
  }
});

test("names the role without a usable password", async (t) => {
  for (const password of [undefined, ""]) {
    assert.deepEqual(
      await migrate(database(secretsRoot(t, password), 5432)),
      stopped("No usable password for factory_migrator in FACTORY_SECRETS_ROOT."),
    );
  }
});

test("says that the database can't be reached", async (t) => {
  const server = createServer();
  const port = await listen(server);
  server.close();
  await once(server, "close");
  assert.deepEqual(
    await migrate(database(secretsRoot(t, "password-canary"), port)),
    stopped("The database at PGHOST and PGPORT can't be reached."),
  );
});

test("says that the database refused the password", async (t) => {
  const root = secretsRoot(t, "password-canary");
  for (const code of ["28P01", "28000"]) {
    assert.deepEqual(
      await migrate(database(root, await refusing(t, code))),
      stopped("The database refused the password of factory_migrator."),
    );
  }
});

test("gives no reason for any other failure", async (t) => {
  const root = secretsRoot(t, "password-canary");
  assert.deepEqual(await migrate(database(root, await refusing(t, "53300"))), stopped());
});

test("refuses an unrecognized command before binding migration credentials", async () => {
  const error = stopped("Expected no arguments, verify, inventory, directory or check.");
  assert.deepEqual(await migrate({}, "verfiy"), error);
  for (const command of ["verify", "inventory", "directory", "check"])
    assert.deepEqual(await migrate({}, command, "extra"), error);
});
