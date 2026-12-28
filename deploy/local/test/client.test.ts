import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { places, startLogins } from "../factory.ts";
import { freePorts } from "./free-ports.ts";

const repository = join(import.meta.dirname, "../../..");

test("a start writes the address and a new owner login for the terminal, and prints no login", async (t) => {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-client-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const at = places(join(user, ".factory"));
  mkdirSync(at.logins, { recursive: true, mode: 0o700 });
  const file = join(at.home, "client.json");
  const port = await freePorts(1);
  const lines: string[] = [];
  const start = async () => {
    const given = await startLogins(at, { FACTORY_PORT: String(port) }, (line) => lines.push(line));
    const written: { url: string; token: string } = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(Object.keys(written), ["url", "token"]);
    assert.equal(written.url, `http://127.0.0.1:${port}`);
    assert.match(written.token, /^[\w-]{43}$/);
    // The programs of the factory don't get the terminal's login.
    assert.ok(!JSON.stringify(given).includes(written.token));
    const { mode, ino } = statSync(file);
    assert.equal(mode & 0o7777, 0o600);
    return { ...written, ino };
  };
  const first = await start();
  chmodSync(file, 0o644);
  const second = await start();
  assert.notEqual(second.token, first.token);
  // Another file took its place in one step, and nothing is left beside it.
  assert.notEqual(second.ino, first.ino);
  assert.deepEqual(readdirSync(at.home).sort(), ["client.json", "logins"]);

  const logins: { device: string; channel?: string; revoked: boolean }[] = JSON.parse(
    execFileSync(process.execPath, ["apps/api/src/main.ts", "login", "list"], {
      cwd: repository,
      env: { FACTORY_LOGIN_ROOT: at.logins },
      encoding: "utf8",
    }),
  );
  const terminal = logins.find(({ device }) => device === "factory-terminal");
  assert.deepEqual([terminal?.channel, terminal?.revoked], ["api", false]);

  // The command line finds the factory with nothing but the home folder.
  const asked: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/versions") {
      const family = { family: "public", majors: [1], current: 1, deprecated: [] };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ bootstrap: 1, families: [family] }));
    }
    asked.push(req.headers.authorization);
    res.writeHead(500).end();
  }).listen(port, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const output = await new Promise<string>((resolve) => {
    execFile(
      process.execPath,
      ["apps/cli/src/main.ts", "status", "item-1"],
      { cwd: repository, env: { HOME: user }, timeout: 10_000 },
      (_error, stdout, stderr) => resolve(`${stdout}${stderr}`),
    );
  });
  assert.ok(asked.includes(`Bearer ${second.token}`), output);
  for (const { token } of [first, second]) assert.ok(![output, ...lines].join("\n").includes(token));
});
