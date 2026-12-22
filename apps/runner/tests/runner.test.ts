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

  // Why: a runner without activities would look alive and do nothing.
  test("refuses to start without host activities and names what is missing", () => {
    const { PATH = "", HOME = "" } = process.env;
    const out = runRunner({
      PATH,
      HOME,
      FACTORY_HOST_ID: "mac-1",
      FACTORY_PROJECTS: P1,
      TEMPORAL_ADDRESS: "127.0.0.1:1",
    });
    assert.equal(out.status, 1);
    assert.match(out.stderr, new RegExp(`no host activities are registered for proj-${P1} on queue "run.mac-1"`));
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
});
