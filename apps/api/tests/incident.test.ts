import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { digest } from "@acharapakha/factory-contracts/digest";
import { main } from "../src/bindings/start.ts";
import { incidentStandIn } from "./stand-ins/incident.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const detectionId = randomUUID();
const entry = randomUUID();
const clear = ["false-positive", detectionId];
const remove = ["confirm", detectionId, entry];
const code = "287082";

function incident(rotated = false, entryIds: string[] = [entry], projectId: string = randomUUID()) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), "incident-"));
  registerTestCleanup(() => rmSync(home, { recursive: true, force: true }));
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
  return async (args: string[], input: string, mode = "") => {
    writeFileSync(path, JSON.stringify({ installation, generation: 1, incident: "open", cases: [current] }));
    const needsCode = mode === "require-code" || mode === "spent";
    if (needsCode) {
      const seedHex = Buffer.from("12345678901234567890").toString("hex");
      const credentials = JSON.stringify({ version: 1, seedHex, recoveryHashes: ["a".repeat(64)] });
      expect((await fileSecretStore({ root: home }).put("stepup/owner", credentials)).ok).toBe(true);
    }
    const { options, output } = await incidentStandIn(mode, projectId, path, input);
    const errors: string[] = [];
    const status = await main(
      ["incident", ...args],
      {
        FACTORY_SECRETS_ROOT: home,
        FACTORY_TOKEN: "synthetic",
        FACTORY_APPROVAL_CODE: String(needsCode),
        FACTORY_INCIDENT_REGISTER: path,
        FACTORY_INCIDENT_SCOPE: digest(["incident", installation, 1, current, args]),
      },
      { out() {}, err: (text) => errors.push(text), onSignal() {} },
      options,
    );
    expect(errors.join("")).toBe(status === 0 ? "" : "Incident confirmation refused.\n");
    return { status, stdout: output.join("") };
  };
}

describe("incident", () => {
  it("a non-UUID in the register never reaches the confirmation prompt", async () => {
    const result = await incident(false, [], "project-slug")(clear, "yes");
    expect(result.stdout).toBe("");
    expect(result.status).toBe(1);
  });

  it("only the owner's current session can answer for a known detection", async () => {
    const run = incident();
    for (const mode of ["delegated", "member", "other-installation", "web"]) {
      const denied = await run(clear, "yes", mode);
      expect(denied.status).toBe(1);
      expect(denied.stdout).toBe("");
    }
    expect((await run(["false-positive", randomUUID()], "yes")).status).toBe(1);
    expect((await run(clear, "yes", "renewed")).status).toBe(1);
  });

  it("incident confirmation requires an answer in a terminal", async () => {
    const run = incident();
    expect((await run(clear, "yes", "pipe")).status).toBe(1);
    expect((await run([...clear, "--yes"], "", "pipe")).status).toBe(1);
    expect((await run([...clear, "--yes"], "yes")).status).toBe(1);
  });

  it("a false positive needs the configured answer before the five-minute deadline", async () => {
    const run = incident();
    expect((await run(clear, "yes", "expired")).status).toBe(1);
    expect((await run(clear, "yes", "require-code")).status).toBe(1);
    expect((await run(clear, code, "require-code")).status).toBe(0);
    const accepted = await run(clear, "yes");
    expect(accepted.status).toBe(0);
    expect(accepted.stdout.includes(detectionId) && accepted.stdout.includes(entry)).toBeTruthy();
  });

  it("removal confirms one exact target with the installation’s chosen method after rotation", async () => {
    expect((await incident()(remove, code)).status).toBe(1);
    const run = incident(true);
    expect((await run(clear, "yes")).status).toBe(1);
    for (const target of [randomUUID(), "empty"]) {
      const wrong = await run(["confirm", detectionId, target], code);
      expect(wrong.status).toBe(1);
      expect(wrong.stdout).toBe("");
    }
    expect((await run(remove, "no")).status).toBe(1);
    expect((await run(remove, "yes")).status).toBe(0);
    expect((await run(remove, "yes", "require-code")).status).toBe(1);
    expect((await run(remove, code, "spent")).status).toBe(1);
    expect((await run(remove, code, "require-code")).status).toBe(0);
  });

  it("an empty set has its own confirmation and a changed rotation invalidates the question", async () => {
    const run = incident(true, []);
    const empty = ["confirm", detectionId, "empty"];
    expect((await run(empty, "yes", "changed")).status).toBe(1);
    const accepted = await run(empty, "yes");
    expect(accepted.status).toBe(0);
    expect(accepted.stdout).toMatch(/no affected entries/);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
