import { expect, onTestFinished, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digest } from "@acharapakha/factory-contracts/digest";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

const detectionId = randomUUID();
const entry = randomUUID();
const clear = ["false-positive", detectionId];
const remove = ["confirm", detectionId, entry];
const code = "287082";

function incident(rotated = false, entryIds: string[] = [entry], projectId: string = randomUUID()) {
  const home = mkdtempSync(join(tmpdir(), "incident-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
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
    expect(result.stderr).toBe(result.status === 0 ? "" : "Incident confirmation refused.\n");
    return result;
  };
}

test("a non-UUID in the register never reaches the confirmation prompt", () => {
  const result = incident(false, [], "project-slug")(clear, "yes");
  expect(result.stdout).toBe("");
  expect(result.status).toBe(1);
});

test("only the owner's current session can answer for a known detection", () => {
  const run = incident();
  for (const mode of ["delegated", "member", "other-installation", "web"]) {
    const denied = run(clear, "yes", mode);
    expect(denied.status).toBe(1);
    expect(denied.stdout).toBe("");
  }
  expect(run(["false-positive", randomUUID()], "yes").status).toBe(1);
  expect(run(clear, "yes", "renewed").status).toBe(1);
});

test("incident confirmation requires an answer in a terminal", () => {
  const run = incident();
  expect(run(clear, "yes", "pipe").status).toBe(1);
  expect(run([...clear, "--yes"], "", "pipe").status).toBe(1);
  expect(run([...clear, "--yes"], "yes").status).toBe(1);
});

test("a false positive needs the configured answer before the five-minute deadline", () => {
  const run = incident();
  expect(run(clear, "yes", "expired").status).toBe(1);
  expect(run(clear, "yes", "require-code").status).toBe(1);
  expect(run(clear, code, "require-code").status).toBe(0);
  const accepted = run(clear, "yes");
  expect(accepted.status).toBe(0);
  expect(accepted.stdout.includes(detectionId) && accepted.stdout.includes(entry)).toBeTruthy();
});

test("removal confirms one exact target with the installation’s chosen method after rotation", () => {
  expect(incident()(remove, code).status).toBe(1);
  const run = incident(true);
  expect(run(clear, "yes").status).toBe(1);
  for (const target of [randomUUID(), "empty"]) {
    const wrong = run(["confirm", detectionId, target], code);
    expect(wrong.status).toBe(1);
    expect(wrong.stdout).toBe("");
  }
  expect(run(remove, "no").status).toBe(1);
  expect(run(remove, "yes").status).toBe(0);
  expect(run(remove, "yes", "require-code").status).toBe(1);
  expect(run(remove, code, "spent").status).toBe(1);
  expect(run(remove, code, "require-code").status).toBe(0);
});

test("an empty set has its own confirmation and a changed rotation invalidates the question", () => {
  const run = incident(true, []);
  const empty = ["confirm", detectionId, "empty"];
  expect(run(empty, "yes", "changed").status).toBe(1);
  const accepted = run(empty, "yes");
  expect(accepted.status).toBe(0);
  expect(accepted.stdout).toMatch(/no affected entries/);
});
