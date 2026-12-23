import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

function start(env: NodeJS.ProcessEnv) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { FACTORY_API_PORT: "0", ...env },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  return [status, stdout, stderr];
}

// Why: agents must not lose their tools in silence because one setting was forgotten, nor the runner its answers or the
// owner the items. A process that stays up without them would look healthy.
test("the service stops and names the setting its tool server or its runner address lacks", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-mcp-")));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, "postgres"), { mode: 0o700 });
  writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
  const env = { FACTORY_MCP_PORT: "0", FACTORY_INSTANCE_ID: "local", FACTORY_SECRETS_ROOT: root };
  for (const [change, cause] of [
    [{ FACTORY_MCP_PORT: "port" }, "FACTORY_MCP_PORT is not a port"],
    [{ FACTORY_INSTANCE_ID: undefined }, "Set FACTORY_INSTANCE_ID to the instance of this service"],
    [{ FACTORY_SECRETS_ROOT: "/missing" }, "The database credential is not available"],
    [{}, "The scanner is not available: binary-path-not-absolute"],
    [{ FACTORY_MCP_PORT: undefined, FACTORY_RUNNER_PORT: "port" }, "FACTORY_RUNNER_PORT is not a port"],
    [
      { FACTORY_MCP_PORT: undefined, FACTORY_SECRETS_ROOT: "/missing", PGHOST: "x" },
      "The database credential is not available",
    ],
    [{ FACTORY_MCP_PORT: undefined, FACTORY_RUNNER_PORT: "0" }, "FACTORY_PROJECTS must name the runner's one project"],
    [
      {
        FACTORY_MCP_PORT: undefined,
        FACTORY_RUNNER_PORT: "0",
        FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111",
      },
      "The runner's key is not available",
    ],
  ] as const)
    assert.deepEqual(start({ ...env, ...change }), [1, "", `API stopped. ${cause}\n`]);
});

// Why: without its database the service would refuse the owner's every command, and nobody would know why.
test("the service stops when the database it was given can't be used", (t) => {
  assert.deepEqual(start({ PGHOST: "127.0.0.1", FACTORY_SECRETS_ROOT: "/missing" }), [
    1,
    "",
    "API stopped. The database credential is not available\n",
  ]);
  // With the credential there, the next thing that is missing is named.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-mcp-")));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, "postgres"), { mode: 0o700 });
  writeFileSync(join(root, "postgres/factory_app"), "password", { mode: 0o600 });
  const [status, , said] = start({ PGHOST: "127.0.0.1", FACTORY_SECRETS_ROOT: root });
  assert.deepEqual([status, said], [1, "API stopped. The logins in FACTORY_LOGIN_ROOT can't be read\n"]);
});

// Why: a tool server left running behind a failed start would keep its database connections and answer agents.
test("no tool server starts when the API port is taken", async (t) => {
  const other = createServer().listen(0, "127.0.0.1");
  t.after(() => other.close());
  await once(other, "listening");
  const address = other.address();
  assert.ok(address && typeof address === "object");
  // The broken tool server setting would be named if it had been reached.
  const env = { FACTORY_API_PORT: String(address.port), FACTORY_MCP_PORT: "port" };
  assert.deepEqual(start(env), [1, "", "API stopped.\n"]);
});
