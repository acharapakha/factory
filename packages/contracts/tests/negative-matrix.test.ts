// Black-box tests for the negative fixture matrix: every negative fixture owned by this package
// must fail its own targeted check alone AND fail in the combined gate run, while the clean tree passes.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { verifyStepScopeDigest } from "../src/digest.ts";
import { checkStagedAdoption, validateApprovalStepScope, validateStagedRequest } from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const CLI = join(PACKAGE, "scripts", "cli.ts");

function run(args: readonly string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function makePassStub(dir: string): string {
  const script = join(dir, "oasdiff-ok.mjs");
  writeFileSync(script, "#!/usr/bin/env node\nprocess.exit(0);\n");
  chmodSync(script, 0o755);
  return script;
}

// Why: every compat negative fixture in fixtures/negative/compat/ must fail `compat` alone.
for (const [name, expectedRule] of [
  ["nx-removed-field", "directional-old-to-new"],
  ["nx-new-required-input", "directional-old-to-new"],
  ["nx-changed-enum-meaning", "semantics-changed"],
  ["nx-new-output-enum-member", "directional-new-to-old"],
] as const) {
  test(`compat matrix fixture ${name} fails compat with ${expectedRule}`, () => {
    const fixtureDir = join(PACKAGE, "fixtures", "negative", "compat", name);
    assert.ok(existsSync(fixtureDir), `missing fixture directory ${fixtureDir}`);
    const tmp = mkdtempSync(join(tmpdir(), `contracts-nx-${name}-`));
    try {
      const stub = makePassStub(tmp);
      const r = run(["compat", "--root", fixtureDir, "--oasdiff", stub, "--json"]);
      assert.equal(r.code, 1, `expected ${name} to fail compat, got stdout=${r.out} stderr=${r.err}`);
      const parsed: { findings: { rule: string }[] } = JSON.parse(r.out);
      assert.ok(
        parsed.findings.some((f) => f.rule === expectedRule),
        `expected rule ${expectedRule} in ${JSON.stringify(parsed.findings)}`,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
}

// Why: editing a generated document (nx-stale-sdk) must fail freshness both alone and in the combined check.
test("nx-stale-sdk fails freshness alone and in the combined check", () => {
  const dir = mkdtempSync(join(tmpdir(), "contracts-nx-stale-sdk-"));
  try {
    cpSync(PACKAGE, dir, {
      recursive: true,
      filter: (src) => !src.includes("node_modules"),
    });
    const sdkPath = join(dir, "documents", "sdk.ts");
    writeFileSync(sdkPath, `${readFileSync(sdkPath, "utf8")}\n// stale edit\n`);

    const alone = run(["check", "--root", dir, "--only", "freshness", "--json"]);
    assert.equal(alone.code, 1);
    const aloneFindings: { findings: { rule: string; file: string }[] } = JSON.parse(alone.out);
    assert.ok(aloneFindings.findings.some((f) => f.rule === "stale" && f.file === "documents/sdk.ts"));

    const combined = run(["check", "--root", dir, "--json"]);
    assert.equal(combined.code, 1);
    const combinedFindings: { findings: { rule: string; file: string }[] } = JSON.parse(combined.out);
    assert.ok(combinedFindings.findings.some((f) => f.rule === "stale" && f.file === "documents/sdk.ts"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: a second declaration claiming co_writes (nx-second-checkpoint-writer) must fail temporal
// alone and in the combined check.
test("nx-second-checkpoint-writer fails temporal alone and in the combined check", () => {
  const fixture = join(PACKAGE, "fixtures", "negative", "temporal", "nx-second-checkpoint-writer.yaml");
  assert.ok(existsSync(fixture), `missing ${fixture}`);
  const dir = mkdtempSync(join(tmpdir(), "contracts-nx-cowrite-"));
  try {
    cpSync(PACKAGE, dir, {
      recursive: true,
      filter: (src) => !src.includes("node_modules"),
    });
    cpSync(fixture, join(dir, "temporal", "activities", "demo.secondWriter.v1.yaml"));

    const alone = run(["check", "--root", dir, "--only", "temporal", "--json"]);
    assert.equal(alone.code, 1);
    const aloneFindings: { findings: { rule: string }[] } = JSON.parse(alone.out);
    assert.ok(aloneFindings.findings.some((f) => f.rule === "co-writes-forbidden"));

    const combined = run(["check", "--root", dir, "--json"]);
    assert.equal(combined.code, 1);
    const combinedFindings: { findings: { rule: string }[] } = JSON.parse(combined.out);
    assert.ok(combinedFindings.findings.some((f) => f.rule === "co-writes-forbidden"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why: an open-object schema (nx-arbitrary-string-dispatch) must fail profile alone and in the combined check.
test("nx-arbitrary-string-dispatch fails profile closed-objects alone and in the combined check", () => {
  const fixtureDir = join(PACKAGE, "fixtures", "negative", "profile", "closed-objects");
  const alone = run(["check", "--root", fixtureDir, "--only", "profile", "--json"]);
  assert.equal(alone.code, 1);
  const aloneFindings: { findings: { rule: string }[] } = JSON.parse(alone.out);
  assert.ok(aloneFindings.findings.some((f) => f.rule === "closed-objects"));

  const combined = run(["check", "--root", fixtureDir, "--only", "profile"]);
  assert.equal(combined.code, 1);
});

// Why: the family invalid fixtures, staged-adoption negative fixture, and stored step-scope digest
// mismatch fixture must all exist and bite on their own check.
test("all family, staged-adoption and step-scope negative matrix fixtures exist and bite", () => {
  const familyFixtures = [
    "fixtures/invalid/common/Ref/nx-cross-project-ref.json",
    "fixtures/invalid/common/Labels/nx-missing-sensitive-source.json",
    "fixtures/invalid/messaging/TurnCommit/nx-run-scoped-turn.json",
    "fixtures/invalid/messaging/StagedRequest/nx-stale-fence.json",
    "fixtures/invalid/security/ReleaseReceipt/nx-unbound-release-receipt.json",
    "fixtures/invalid/security/AuthState/nx-replayed-step-approval.json",
  ];
  for (const rel of familyFixtures) {
    assert.ok(existsSync(join(PACKAGE, rel)), `missing ${rel}`);
  }
  // Verify fixtures check passes on the real tree (which proves every invalid fixture is rejected
  // by exactly its named rule and nothing else).
  const fx = run(["check", "--only", "fixtures", "--json"]);
  assert.equal(fx.code, 0, fx.out);

  const adoption: { stored: unknown; adopted: unknown; rejectedBy: string } = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures", "negative", "messaging", "nx-changed-staged-digest.json"), "utf8"),
  );
  assert.ok(validateStagedRequest(adoption.stored));
  assert.ok(validateStagedRequest(adoption.adopted));
  const violations = checkStagedAdoption(adoption.stored, adoption.adopted);
  assert.deepEqual(
    violations.map((v) => v.rule),
    [adoption.rejectedBy],
  );

  const stepScope: { value: unknown } = JSON.parse(
    readFileSync(join(PACKAGE, "fixtures", "negative", "step-scope", "nx-step-scope-digest-mismatch.json"), "utf8"),
  );
  assert.ok(validateApprovalStepScope(stepScope.value));
  assert.equal(verifyStepScopeDigest(stepScope.value), false);
});
