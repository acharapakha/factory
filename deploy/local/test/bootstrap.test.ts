import { expect, onTestFinished, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Every user of the host can list the arguments of a program, so a password may only travel in the environment.
test("the database bootstrap passes no password as an argument", () => {
  const dir = mkdtempSync(join(tmpdir(), "bootstrap-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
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
  expect(run(env).status).toBe(0);
  const seen = readFileSync(log, "utf8");
  expect(seen).toMatch(/ON_ERROR_STOP=1/);
  expect(!seen.includes("canary")).toBeTruthy();
  // Without its password a role would keep an old one, so a missing one stops the run.
  for (const name of names) {
    const { [name]: _, ...rest } = env;
    expect(run(rest).status, name).not.toBe(0);
  }
});
