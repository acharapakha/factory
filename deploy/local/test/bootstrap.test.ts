import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Every user of the host can list the arguments of a program, so a password may only travel in the environment.
test("the database bootstrap passes no password as an argument", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "bootstrap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "arguments");
  writeFileSync(join(dir, "psql"), `#!/bin/sh\nprintf '%s\\n' "$@" >> "${log}"\necho t\n`, { mode: 0o755 });
  const roles = ["TEMPORAL_DB", "FACTORY_MIGRATOR", "FACTORY_APP", "FACTORY_REMEDIATION_SVC", "FACTORY_INGRESS"];
  const names = [...roles, "FACTORY_SUPERVISOR", "FACTORY_PROXY"].map((name) => `${name}_PASSWORD`);
  const env: Record<string, string> = {
    PATH: `${dir}:/usr/bin:/bin`,
    PGUSER: "admin",
    PGDATABASE: "factory",
    ...Object.fromEntries(names.map((name) => [name, `canary-${name}`])),
  };
  const run = (given: Record<string, string>) =>
    spawnSync("/bin/sh", [join(import.meta.dirname, "../postgres/bootstrap.sh")], { env: given, encoding: "utf8" });
  assert.equal(run(env).status, 0);
  const seen = readFileSync(log, "utf8");
  assert.match(seen, /ON_ERROR_STOP=1/);
  assert.ok(!seen.includes("canary"));
  // Without its password a role would keep an old one, so a missing one stops the run.
  for (const name of names) {
    const { [name]: _, ...rest } = env;
    assert.notEqual(run(rest).status, 0, name);
  }
});
