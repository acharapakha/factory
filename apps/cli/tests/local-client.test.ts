import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { chmod, link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { compiled } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const MCP = fileURLToPath(new URL("../src/mcp.ts", import.meta.url));
const LOGIN = "file-login-canary";

/** An API that accepts no login, and notes which one it was asked with. */
async function refusingApi() {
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
  onTestFinished(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, logins };
}

/** A home folder of its own, so that no command reads the real one. */
async function home() {
  const user = await mkdtemp(join(tmpdir(), "factory-client-"));
  onTestFinished(() => rm(user, { recursive: true, force: true }));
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
    expect(`${run.stdout}${run.stderr}`).not.toMatch(/login-canary/);
    expect(run.status, run.stderr).toBe(1);
    return JSON.parse(run.stderr).code as string;
  }
  return { user, file, write, refusal };
}

const written = (url: string, token = LOGIN) => JSON.stringify({ url, token });

test("a command without variables uses the address and the login of the file", async () => {
  const api = await refusingApi();
  const { write, refusal } = await home();
  await write(written(api.url));
  expect(await refusal()).toBe("unauthenticated");
  expect(api.logins).toStrictEqual([`Bearer ${LOGIN}`]);
});

test("the terminal takes its login from FACTORY_HOME even with a login in the user's home", async () => {
  const api = await refusingApi();
  const { write, refusal } = await home();
  await write(written(api.url, "other-login-canary"));
  const trial = await home();
  await trial.write(written(api.url));
  await refusal({ FACTORY_HOME: join(trial.user, ".factory") });
  expect(api.logins).toStrictEqual([`Bearer ${LOGIN}`]);
});

test("the terminal refuses a relative FACTORY_HOME", async () => {
  const { refusal } = await home();
  expect(await refusal({ FACTORY_HOME: "trial" })).toBe("invalid_factory_home");
});

// Why: the login of the file and an address from elsewhere, or the reverse, must never come together.
test("as soon as one variable is set, only the variables count", async () => {
  const [filed, named] = [await refusingApi(), await refusingApi()];
  const { user, write, refusal } = await home();
  await write(written(filed.url));
  const tokenFile = join(user, "login");
  await writeFile(tokenFile, "own-login-canary\n", { mode: 0o600 });

  for (const variables of [{ FACTORY_TOKEN: "variable-login-canary" }, { FACTORY_TOKEN_FILE: tokenFile }]) {
    expect(await refusal(variables)).toBe("client_unconfigured");
  }
  expect(await refusal({ FACTORY_API_URL: named.url })).toBe("unauthenticated");
  expect([filed.logins, named.logins]).toStrictEqual([[], []]);

  await refusal({ FACTORY_API_URL: named.url, FACTORY_TOKEN: "variable-login-canary" });
  await refusal({ FACTORY_API_URL: named.url, FACTORY_TOKEN_FILE: tokenFile });
  expect(named.logins).toStrictEqual(["Bearer variable-login-canary", "Bearer own-login-canary"]);
  expect(filed.logins).toStrictEqual([]);
});

test("a file that others can read, that is too large or that is no file is refused", async () => {
  const api = await refusingApi();
  const { file, write, refusal } = await home();
  for (const mode of [0o640, 0o604, 0o644]) {
    await write(written(api.url), mode);
    expect(await refusal()).toBe("unauthenticated");
  }
  await write(written(api.url).padEnd(4097));
  expect(await refusal()).toBe("unauthenticated");
  await rm(file);
  await mkdir(file, { mode: 0o700 });
  expect(await refusal()).toBe("unauthenticated");
  expect(api.logins).toStrictEqual([]);

  await write(written(api.url).padEnd(4096));
  await refusal();
  expect(api.logins).toStrictEqual([`Bearer ${LOGIN}`]);
});

test("a linked file is refused, also when what it points to is private", async () => {
  const api = await refusingApi();
  const { user, file, refusal } = await home();
  const target = join(user, "elsewhere.json");
  await writeFile(target, written(api.url), { mode: 0o600 });
  await symlink(target, file);
  expect(await refusal()).toBe("unauthenticated");
  // A link to nothing is still a link, not a missing file.
  await rm(target);
  expect(await refusal()).toBe("unauthenticated");
  expect(api.logins).toStrictEqual([]);
});

test("a file with a second hard link is refused", async () => {
  const api = await refusingApi();
  const { user, file, write, refusal } = await home();
  await write(written(api.url));
  await link(file, join(user, "elsewhere.json"));
  expect(await refusal()).toBe("unauthenticated");
  expect(api.logins).toStrictEqual([]);
});

test("a missing file, another form or another kind of address leaves the command unconfigured", async () => {
  const { write, refusal } = await home();
  expect(await refusal()).toBe("client_unconfigured");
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
    expect(await refusal(), text).toBe("client_unconfigured");
  }
});

test("a program that an agent's app starts never uses the file", async () => {
  const api = await refusingApi();
  const { user, write } = await home();
  await write(written(api.url));
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [MCP], env: { HOME: user } }));
  onTestFinished(() => client.close());
  const { content, isError } = await client.callTool({ name: "factory_projects", arguments: {} });
  const [part] = content;
  if (!(part?.type === "text")) expect.unreachable();
  if (isError !== true) expect.unreachable();
  if (JSON.parse(part.text).code !== "agent_login_missing") expect.unreachable();
  expect(part.text).not.toMatch(/login-canary/);
  expect(api.logins).toStrictEqual([]);
});
