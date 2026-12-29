import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

describe("bootstrap", () => {
  // Every user of the host can list the arguments of a program, so a password may only travel in the environment.
  it("the database bootstrap passes no password as an argument", () => {
    const script = readFileSync(new URL("../postgres/bootstrap.sh", import.meta.url), "utf8").replace(/\\\n\s*/g, " ");
    const names = [
      "TEMPORAL_DB",
      "FACTORY_MIGRATOR",
      "FACTORY_APP",
      "FACTORY_REMEDIATION_SVC",
      "FACTORY_INGRESS",
      "FACTORY_SUPERVISOR",
      "FACTORY_PROXY",
    ].map((role) => `${role}_PASSWORD`);

    const calls = [...script.matchAll(/\bpsql (-[^\n]+)/g)].map(([, args]) => args);
    expect(calls).toStrictEqual([
      "-X -tAc 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user')\"",
      "-X -q -v ON_ERROR_STOP=1 -v VERBOSITY=terse <<'SQL'",
      "-X -q -v ON_ERROR_STOP=1 -d \"$db\" <<'SQL'",
    ]);

    const setup = script.slice(0, script.indexOf("psql -X -q"));
    const exports = setup.match(/^export (.*)$/m)?.[1]?.split(/\s+/);
    const required = setup.match(/^: (.*)$/m)?.[1]?.split(/\s+/);
    expect(setup).toMatch(/^set -eu$/m);
    expect(exports).toStrictEqual(names);
    expect(required).toStrictEqual(names.map((name) => `"\${${name}?}"`));
    expect([...script.matchAll(/^\\getenv \w+ (\w+)$/gm)].map(([, name]) => name)).toStrictEqual(names);
  });
});
