import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, test } from "node:test";

const P1 = "11111111-aaaa-4111-8111-111111111111";
const FORBIDDEN_KEYS = [
  "PGHOST",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "DATABASE_URL",
  "NATS_SERVERS",
  "NATS_URL",
  "NATS_CREDENTIALS",
  "NATS_CREDS",
  "NATS_PROVISIONING",
  "TEMPORAL_API_KEY",
  "TEMPORAL_ADMIN_CREDENTIALS",
  "FACTORY_SECRETS_ROOT",
] as const;

function runRunner(env: Readonly<Record<string, string>>): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("apps/runner process isolation and startup", () => {
  // Why: the runner must never receive database, NATS, secret-store root, or general Temporal credentials.
  test("refuses database, NATS, secrets-root, and general Temporal login env vars without leaking their values", () => {
    const canary = "synthetic-forbidden-credential-value";
    for (const key of FORBIDDEN_KEYS) {
      const out = runRunner({
        FACTORY_HOST_ID: "mac-1",
        FACTORY_PROJECTS: P1,
        [key]: canary,
      });
      assert.equal(out.status, 1, `expected runner to exit 1 when ${key} is set`);
      assert.equal(out.stdout, "");
      assert.ok(out.stderr.includes(key), `expected stderr to name ${key}: ${out.stderr}`);
      assert.ok(!out.stderr.includes(canary), `stderr leaked credential value for ${key}`);
    }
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
