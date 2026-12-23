import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// Why: agents must not lose their tools in silence because one setting was forgotten, nor the runner its answers.
test("the service does not start with a half configured tool server or runner address", () => {
  for (const env of [
    { FACTORY_MCP_PORT: "port", FACTORY_INSTANCE_ID: "local" },
    { FACTORY_MCP_PORT: "0" },
    { FACTORY_MCP_PORT: "0", FACTORY_INSTANCE_ID: "local", FACTORY_SECRETS_ROOT: "/missing" },
    { FACTORY_RUNNER_PORT: "port", FACTORY_INSTANCE_ID: "local" },
    { FACTORY_RUNNER_PORT: "0", FACTORY_INSTANCE_ID: "local", FACTORY_SECRETS_ROOT: "/missing" },
  ]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
      cwd: new URL("../", import.meta.url),
      env: { FACTORY_API_PORT: "0", ...env },
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.deepEqual([status, stdout, stderr], [1, "", "API stopped.\n"], JSON.stringify(env));
  }
});
