import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const P1 = "11111111-aaaa-4111-8111-111111111111";
function runRunner(env: Readonly<Record<string, string>>): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("apps/runner process isolation and startup", () => {
  // Why: the runner must not reach the database, NATS or the secret store. The names are those the local deployment
  // sets, and one nobody has thought of: only an allowlist refuses that.
  test("refuses every variable that is not on the allowlist, without showing its value", () => {
    const canary = "synthetic-credential-value";
    const compose = readFileSync(new URL("../../../deploy/local/compose.yaml", import.meta.url), "utf8");
    const deployed = [...compose.matchAll(/^\s+(\w*(?:PASSWORD|PWD|USER))\s*:/gm)].flatMap((match) => match[1] ?? []);
    assert.ok(deployed.includes("FACTORY_APP_PASSWORD"));
    const others = ["DATABASE_URL", "NATS_PROVISIONING", "FACTORY_SECRETS_ROOT", "TEMPORAL_API_KEY", "SOME_NEW_TOKEN"];
    const names = [...new Set([...deployed, ...others])];
    const out = runRunner({
      FACTORY_HOST_ID: "mac-1",
      FACTORY_PROJECTS: P1,
      ...Object.fromEntries(names.map((name) => [name, canary])),
    });
    assert.equal(out.status, 1);
    assert.equal(out.stdout, "");
    for (const name of names) assert.match(out.stderr, new RegExp(`\\b${name}\\b`));
    assert.ok(!out.stderr.includes(canary));
  });

  // Why: the runner must refuse shared namespace mode and missing or invalid host IDs before connecting.
  test("refuses shared namespace mode and missing or invalid FACTORY_HOST_ID", () => {
    const shared = runRunner({ FACTORY_HOST_ID: "mac-1", FACTORY_PROJECTS: P1, FACTORY_NAMESPACE_MODE: "shared" });
    assert.equal(shared.status, 1);
    assert.match(shared.stderr, /shared.*not supported/i);

    const noHost = runRunner({ FACTORY_PROJECTS: P1 });
    assert.equal(noHost.status, 1);
    assert.match(noHost.stderr, /FACTORY_HOST_ID/);

    const badHost = runRunner({ FACTORY_HOST_ID: "../bad", FACTORY_PROJECTS: P1 });
    assert.equal(badHost.status, 1);
    assert.match(badHost.stderr, /FACTORY_HOST_ID/);
  });

  /** A start with this list and no further setting of the host, so an accepted list stops at the next one. */
  const startWithHosts = (list?: string, projects = P1) =>
    runRunner({
      FACTORY_HOST_ID: "mac-1",
      FACTORY_PROJECTS: projects,
      FACTORY_SANDBOX_IMAGE: `sandbox@sha256:${"a".repeat(64)}`,
      ...(list !== undefined && { FACTORY_ALLOWED_HOSTS: list }),
    });

  // Why: one wrong name makes the proxy refuse all its settings, so no sandbox would reach any host.
  test("refuses an entry of FACTORY_ALLOWED_HOSTS that is not a host name, by its number only", () => {
    const wrong = ["https://b.example", "b.example:443", "b.example/x", "B.example", "*.b.example", "192.0.2.1", "b"];
    for (const entry of wrong) {
      const out = startWithHosts(` ,a.example,, ${entry},`);
      assert.equal(out.status, 1, entry);
      // The whole output, so the entry is nowhere in it.
      assert.equal(
        out.stderr,
        "Runner stopped: FACTORY_ALLOWED_HOSTS: entry 2 is not a host name. Write plain names in lower case, such as registry.npmjs.org, without https://, port, path or *.\n",
        entry,
      );
    }
  });

  test("accepts plain names, spaces around them, empty entries and no list", () => {
    for (const list of ["a.example", " a.example , b.example,c.example ", "a.example,", "", undefined]) {
      assert.equal(startWithHosts(list).stderr, "Runner stopped: Set FACTORY_DATA_ROOT\n", list);
    }
  });

  // Why: the launcher always gives the user's own folder, so a runner that refuses it never starts.
  test("accepts the user's own folder", () => {
    const out = runRunner({
      FACTORY_HOST_ID: "mac-1",
      FACTORY_PROJECTS: P1,
      FACTORY_SANDBOX_IMAGE: `sandbox@sha256:${"a".repeat(64)}`,
      FACTORY_OWN_ROOT: "/home/x/.factory/own",
    });
    assert.equal(out.stderr, "Runner stopped: Set FACTORY_DATA_ROOT\n");
  });

  // Why: with a shared list, a sandbox of one project reaches the hosts that were meant for another.
  test("refuses one list of hosts for several projects", () => {
    const both = `${P1},22222222-aaaa-4222-8222-222222222222`;
    const refused = startWithHosts("a.example", both);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /FACTORY_ALLOWED_HOSTS is for one project.*FACTORY_PROJECT_HOSTS/);
    for (const list of [" ,", undefined])
      assert.equal(startWithHosts(list, both).stderr, "Runner stopped: Set FACTORY_DATA_ROOT\n", list);
  });
});
