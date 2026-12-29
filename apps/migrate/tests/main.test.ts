import { afterEach, describe, expect, it } from "bun:test";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "@acharapakha/factory-testkit/leftovers";

import { migrate as runMigration } from "../src/bindings/migration.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

async function migrate(env: Record<string, string>, ...args: string[]) {
  const result = await runMigration(args, { PGPASSWORD: "private-canary", ...env });
  return {
    status: result.failed ? 1 : 0,
    stdout: result.output ? `${result.output}\n` : "",
    stderr: result.error ? `${result.error}\n` : "",
  };
}

/** The whole output, so no path, value or driver message can be in it. */
const stopped = (reason?: string) => ({
  status: 1,
  stdout: "",
  stderr: `Migration stopped.${reason ? ` ${reason}` : ""}\n`,
});

function secretsRoot(password?: string) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "migrate-")));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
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
  registerTestCleanup(() => void server.close());
  return listen(server);
}

const database = (root: string, port: number) => ({
  FACTORY_SECRETS_ROOT: root,
  PGHOST: "127.0.0.1",
  PGPORT: String(port),
  PGDATABASE: "factory",
});

describe("main", () => {
  // A missing credential must stop startup without falling back to ambient driver credentials or logging them.
  it("says that the secrets folder can't be used", async () => {
    const open = secretsRoot();
    chmodSync(open, 0o755);
    for (const root of ["relative-canary", join(secretsRoot(), "missing-canary"), open]) {
      expect(await migrate({ FACTORY_SECRETS_ROOT: root })).toStrictEqual(
        stopped("FACTORY_SECRETS_ROOT must be an absolute folder of this user with mode 0700, without links."),
      );
    }
  });

  it("names the role without a usable password", async () => {
    for (const password of [undefined, ""]) {
      expect(await migrate(database(secretsRoot(password), 5432))).toStrictEqual(
        stopped("No usable password for factory_migrator in FACTORY_SECRETS_ROOT."),
      );
    }
  });

  it("says that the database can't be reached", async () => {
    const server = createServer();
    const port = await listen(server);
    server.close();
    await once(server, "close");
    expect(await migrate(database(secretsRoot("password-canary"), port))).toStrictEqual(
      stopped("The database at PGHOST and PGPORT can't be reached."),
    );
  });

  it("says that the database refused the password", async () => {
    const root = secretsRoot("password-canary");
    for (const code of ["28P01", "28000"]) {
      expect(await migrate(database(root, await refusing(code)))).toStrictEqual(
        stopped("The database refused the password of factory_migrator."),
      );
    }
  });

  it("gives no reason for any other failure", async () => {
    const root = secretsRoot("password-canary");
    expect(await migrate(database(root, await refusing("53300")))).toStrictEqual(stopped());
  });

  it("refuses an unrecognized command before binding migration credentials", async () => {
    const error = stopped("Expected no arguments, verify, inventory, directory or check.");
    expect(await migrate({}, "verfiy")).toStrictEqual(error);
    for (const command of ["verify", "inventory", "directory", "check"])
      expect(await migrate({}, command, "extra")).toStrictEqual(error);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
