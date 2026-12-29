import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { chmod, link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { compiled } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const MCP = fileURLToPath(new URL("../src/mcp.ts", import.meta.url));
const LOGIN = "file-login-canary";

/** An API that accepts no login, and notes which one it was asked with. */
async function refusingApi(t: TestContext) {
  const logins: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/versions") {
      const family = { family: "public", majors: [1], current: 1, deprecated: [] };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ bootstrap: 1, families: [family] }));
    }
    logins.push(req.headers.authorization);
    res.writeHead(401, { "content-type": "application/problem+json" }).end(
      JSON.stringify({
        type: "urn:factory:problem:unauthenticated",
        title: "Unauthenticated",
        status: 401,
        code: "unauthenticated",
        retryable: false,
        correlationId: "corr-1",
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, logins };
}

/** A home folder of its own, so that no command reads the real one. */
async function home(t: TestContext) {
  const user = await mkdtemp(join(tmpdir(), "factory-client-"));
  t.after(() => rm(user, { recursive: true, force: true }));
  await mkdir(join(user, ".factory"), { mode: 0o700 });
  const file = join(user, ".factory", "client.json");
  const write = async (text: string, mode = 0o600) => {
    await rm(file, { recursive: true, force: true });
    await writeFile(file, text);
    await chmod(file, mode);
  };
  /** Runs a command and returns the code it was refused with. */
  async function refusal(variables: Record<string, string> = {}) {
    const env = { HOME: user, ...compiled, ...variables };
    const run = await new Promise<{ status: unknown; stdout: string; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        [MAIN, "status", "item-1", "--json"],
        { env, timeout: 10_000 },
        (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr }),
      );
    });
    assert.doesNotMatch(`${run.stdout}${run.stderr}`, /login-canary/);
    assert.equal(run.status, 1, run.stderr);
    return JSON.parse(run.stderr).code as string;
  }
  return { user, file, write, refusal };
}

const written = (url: string, token = LOGIN) => JSON.stringify({ url, token });

test("a command without variables uses the address and the login of the file", async (t) => {
  const api = await refusingApi(t);
  const { write, refusal } = await home(t);
  await write(written(api.url));
  assert.equal(await refusal(), "unauthenticated");
  assert.deepEqual(api.logins, [`Bearer ${LOGIN}`]);
});

test("the terminal takes its login from FACTORY_HOME even with a login in the user's home", async (t) => {
  const api = await refusingApi(t);
  const { write, refusal } = await home(t);
  await write(written(api.url, "other-login-canary"));
  const trial = await home(t);
  await trial.write(written(api.url));
  await refusal({ FACTORY_HOME: join(trial.user, ".factory") });
  assert.deepEqual(api.logins, [`Bearer ${LOGIN}`]);
});

test("the terminal refuses a relative FACTORY_HOME", async (t) => {
  const { refusal } = await home(t);
  assert.equal(await refusal({ FACTORY_HOME: "trial" }), "invalid_factory_home");
});

// Why: the login of the file and an address from elsewhere, or the reverse, must never come together.
test("as soon as one variable is set, only the variables count", async (t) => {
  const [filed, named] = [await refusingApi(t), await refusingApi(t)];
  const { user, write, refusal } = await home(t);
  await write(written(filed.url));
  const tokenFile = join(user, "login");
  await writeFile(tokenFile, "own-login-canary\n", { mode: 0o600 });

  for (const variables of [{ FACTORY_TOKEN: "variable-login-canary" }, { FACTORY_TOKEN_FILE: tokenFile }]) {
    assert.equal(await refusal(variables), "client_unconfigured");
  }
  assert.equal(await refusal({ FACTORY_API_URL: named.url }), "unauthenticated");
  assert.deepEqual([filed.logins, named.logins], [[], []]);

  await refusal({ FACTORY_API_URL: named.url, FACTORY_TOKEN: "variable-login-canary" });
  await refusal({ FACTORY_API_URL: named.url, FACTORY_TOKEN_FILE: tokenFile });
  assert.deepEqual(named.logins, ["Bearer variable-login-canary", "Bearer own-login-canary"]);
  assert.deepEqual(filed.logins, []);
});

test("a file that others can read, that is too large or that is no file is refused", async (t) => {
  const api = await refusingApi(t);
  const { file, write, refusal } = await home(t);
  for (const mode of [0o640, 0o604, 0o644]) {
    await write(written(api.url), mode);
    assert.equal(await refusal(), "unauthenticated");
  }
  await write(written(api.url).padEnd(4097));
  assert.equal(await refusal(), "unauthenticated");
  await rm(file);
  await mkdir(file, { mode: 0o700 });
  assert.equal(await refusal(), "unauthenticated");
  assert.deepEqual(api.logins, []);

  await write(written(api.url).padEnd(4096));
  await refusal();
  assert.deepEqual(api.logins, [`Bearer ${LOGIN}`]);
});

test("a linked file is refused, also when what it points to is private", async (t) => {
  const api = await refusingApi(t);
  const { user, file, refusal } = await home(t);
  const target = join(user, "elsewhere.json");
  await writeFile(target, written(api.url), { mode: 0o600 });
  await symlink(target, file);
  assert.equal(await refusal(), "unauthenticated");
  // A link to nothing is still a link, not a missing file.
  await rm(target);
  assert.equal(await refusal(), "unauthenticated");
  assert.deepEqual(api.logins, []);
});

test("a file with a second hard link is refused", async (t) => {
  const api = await refusingApi(t);
  const { user, file, write, refusal } = await home(t);
  await write(written(api.url));
  await link(file, join(user, "elsewhere.json"));
  assert.equal(await refusal(), "unauthenticated");
  assert.deepEqual(api.logins, []);
});

test("a missing file, another form or another kind of address leaves the command unconfigured", async (t) => {
  const { write, refusal } = await home(t);
  assert.equal(await refusal(), "client_unconfigured");
  const url = "http://127.0.0.1:8090";
  for (const text of [
    "",
    // A syntax error would quote this.
    LOGIN,
    "null",
    "[]",
    JSON.stringify({ url }),
    JSON.stringify({ token: LOGIN }),
    JSON.stringify({ url, token: 1 }),
    written("127.0.0.1:8090"),
    written("localhost:8090"),
    written("ftp://127.0.0.1:8090"),
  ]) {
    await write(text);
    assert.equal(await refusal(), "client_unconfigured", text);
  }
});

test("a program that an agent's app starts never uses the file", async (t) => {
  const api = await refusingApi(t);
  const { user, write } = await home(t);
  await write(written(api.url));
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [MCP], env: { HOME: user } }));
  t.after(() => client.close());
  const { content, isError } = await client.callTool({ name: "factory_projects", arguments: {} });
  const [part] = content;
  assert.ok(part?.type === "text");
  assert.equal(isError, true);
  assert.equal(JSON.parse(part.text).code, "agent_login_missing");
  assert.doesNotMatch(part.text, /login-canary/);
  assert.deepEqual(api.logins, []);
});
