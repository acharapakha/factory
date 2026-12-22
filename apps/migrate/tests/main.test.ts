import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// A missing credential must stop startup without falling back to ambient driver credentials or logging them.
test("exits closed when the secret store cannot be bound", () => {
  const result = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { PGPASSWORD: "private-canary", FACTORY_SECRETS_ROOT: "relative-canary" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "Migration stopped.\n");
});
