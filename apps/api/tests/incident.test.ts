import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

const detectionId = randomUUID();
const entry = randomUUID();
const clear = ["false-positive", detectionId];
const remove = ["confirm", detectionId, entry];
const code = "287082";

function incident(t: TestContext, rotated = false, entryIds: string[] = [entry], projectId: string = randomUUID()) {
  const home = mkdtempSync(join(tmpdir(), "incident-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const path = join(home, "register.json");
  const installation = randomUUID();
  const current = {
    detectionId,
    projectId,
    entryIds,
    reason: "suspected_secret",
    revision: randomUUID(),
    detectedAt: new Date().toISOString(),
    ...(rotated ? { tag: "rotated_verified", rotationEvidenceDigest: digest("revoked") } : { tag: "quarantined" }),
  };
  return (args: string[], input: string, mode = "") => {
    writeFileSync(path, JSON.stringify({ installation, generation: 1, incident: "open", cases: [current] }));
    const result = spawnSync(
      process.execPath,
      [
        "--experimental-test-module-mocks",
        "--disable-warning=ExperimentalWarning",
        "--import",
        "./tests/stand-ins/incident.ts",
        "src/main.ts",
        "incident",
        ...args,
      ],
      {
        cwd: new URL("../", import.meta.url),
        input: `${input}\n`,
        encoding: "utf8",
        timeout: PROGRAM_LIMIT_MS,
        env: {
          HOME: home,
          FACTORY_SECRETS_ROOT: home,
          MODE: mode,
          PROJECT: projectId,
          FACTORY_TOKEN: "synthetic",
          FACTORY_APPROVAL_CODE: String(mode === "require-code" || mode === "spent"),
          FACTORY_INCIDENT_REGISTER: path,
          FACTORY_INCIDENT_SCOPE: digest(["incident", installation, 1, current, args]),
        },
      },
    );
    assert.equal(result.stderr, result.status === 0 ? "" : "Incident confirmation refused.\n");
    return result;
  };
}

test("a non-UUID in the register never reaches the confirmation prompt", (t) => {
  const result = incident(t, false, [], "project-slug")(clear, "yes");
  assert.equal(result.stdout, "");
  assert.equal(result.status, 1);
});

test("only the owner's current session can answer for a known detection", (t) => {
  const run = incident(t);
  for (const mode of ["delegated", "member", "other-installation", "web"]) {
    const denied = run(clear, "yes", mode);
    assert.equal(denied.status, 1);
    assert.equal(denied.stdout, "");
  }
  assert.equal(run(["false-positive", randomUUID()], "yes").status, 1);
  assert.equal(run(clear, "yes", "renewed").status, 1);
});

test("incident confirmation requires an answer in a terminal", (t) => {
  const run = incident(t);
  assert.equal(run(clear, "yes", "pipe").status, 1);
  assert.equal(run([...clear, "--yes"], "", "pipe").status, 1);
  assert.equal(run([...clear, "--yes"], "yes").status, 1);
});

test("a false positive needs the configured answer before the five-minute deadline", (t) => {
  const run = incident(t);
  assert.equal(run(clear, "yes", "expired").status, 1);
  assert.equal(run(clear, "yes", "require-code").status, 1);
  assert.equal(run(clear, code, "require-code").status, 0);
  const accepted = run(clear, "yes");
  assert.equal(accepted.status, 0);
  assert.ok(accepted.stdout.includes(detectionId) && accepted.stdout.includes(entry));
});

test("removal confirms one exact target with the installation’s chosen method after rotation", (t) => {
  assert.equal(incident(t)(remove, code).status, 1);
  const run = incident(t, true);
  assert.equal(run(clear, "yes").status, 1);
  for (const target of [randomUUID(), "empty"]) {
    const wrong = run(["confirm", detectionId, target], code);
    assert.equal(wrong.status, 1);
    assert.equal(wrong.stdout, "");
  }
  assert.equal(run(remove, "no").status, 1);
  assert.equal(run(remove, "yes").status, 0);
  assert.equal(run(remove, "yes", "require-code").status, 1);
  assert.equal(run(remove, code, "spent").status, 1);
  assert.equal(run(remove, code, "require-code").status, 0);
});

test("an empty set has its own confirmation and a changed rotation invalidates the question", (t) => {
  const run = incident(t, true, []);
  const empty = ["confirm", detectionId, "empty"];
  assert.equal(run(empty, "yes", "changed").status, 1);
  const accepted = run(empty, "yes");
  assert.equal(accepted.status, 0);
  assert.match(accepted.stdout, /no affected entries/);
});
