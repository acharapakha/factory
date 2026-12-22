// Recovery, remediation and context summary contracts:
// - DivergenceReport closes its check set, adds incomplete + unread, and rejects consistent with unread checks;
// - IngestRequest replaces JournalRef on recovery.ingestJournal.v1;
// - QuarantineRequest is tagged detect/contain/clear and rejects detect with neither targets nor outside copies;
// - TombstoneRequest requires approvalId; RotationVerificationRequest carries humanStepId;
// - RemediationDisposition uses the secret_remediation state set with affectedRunIds, remaining and optional rotation;
// - factory.remediation.secret_detected.v1 appears in the AsyncAPI document and catalogue;
// - context.recordSummary.v1 is declared with RecordSummaryRequest/Result and works through implementActivity.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  ActivityContractError,
  checkRules,
  implementActivity,
  validateDivergenceReport,
  validateIngestRequest,
  validateQuarantineRequest,
  validateRecordSummaryRequest,
  validateRecordSummaryResult,
  validateRemediationDisposition,
  validateRotationVerificationRequest,
  validateSecretDetectedEvent,
  validateTombstoneRequest,
} from "../src/index.ts";
import { activities } from "../src/temporal.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

const CAUSATION = {
  variant: "command",
  commandId: "cmd-1",
  correlationId: "cor-1",
} as const;

const DIVERGENCE_UUID_V5 = "86f27503-dc26-587d-a258-4ee234574c5b";
const DIVERGENCE_UUID_V4 = "86f27503-dc26-487d-a258-4ee234574c5b";

// Why: a failed reconciliation read must never be reported as consistent; consistent with unread checks
// and unknown check codes must both fail, while incomplete must name at least one unread check, and
// divergenceId must be a UUIDv5 (derivation is checked by the producer).
test("DivergenceReport rejects consistent with unread checks, accepts incomplete, closes the check set, and requires UUIDv5 divergenceId", () => {
  const base = { scope: { projectId: "proj-1" }, checkedAt: "2026-12-22T10:00:00.000Z" };

  assert.equal(validateDivergenceReport({ variant: "consistent", ...base }), true);
  assert.equal(validateDivergenceReport({ variant: "consistent", ...base, unread: [] }), true);
  assert.equal(validateDivergenceReport({ variant: "consistent", ...base, unread: ["R-1"] }), false);

  assert.equal(validateDivergenceReport({ variant: "incomplete", ...base, unread: ["R-1", "R-9"] }), true);
  assert.equal(validateDivergenceReport({ variant: "incomplete", ...base, unread: [] }), false);

  assert.equal(
    validateDivergenceReport({
      variant: "flagged",
      ...base,
      divergences: [{ divergenceId: DIVERGENCE_UUID_V5, check: "R-4", subjectId: "item-1" }],
      unread: ["R-10"],
    }),
    true,
  );
  assert.equal(
    validateDivergenceReport({
      variant: "flagged",
      ...base,
      divergences: [{ divergenceId: "div-1", check: "R-4", subjectId: "item-1" }],
    }),
    false,
  );
  assert.equal(
    validateDivergenceReport({
      variant: "flagged",
      ...base,
      divergences: [{ divergenceId: DIVERGENCE_UUID_V4, check: "R-4", subjectId: "item-1" }],
    }),
    false,
  );
  assert.equal(
    validateDivergenceReport({
      variant: "flagged",
      ...base,
      divergences: [{ divergenceId: DIVERGENCE_UUID_V5, check: "R-3", subjectId: "item-1" }],
    }),
    false,
  );
});

// Why: boot-time journal ingestion drains a whole project without a run or journal ID, so
// recovery.ingestJournal.v1 takes IngestRequest ({projectId, runId?}).
test("IngestRequest accepts project-wide and per-run scopes and is bound to recovery.ingestJournal.v1", () => {
  assert.equal(validateIngestRequest({ projectId: "proj-1" }), true);
  assert.equal(validateIngestRequest({ projectId: "proj-1", runId: "run-1" }), true);
  assert.equal(validateIngestRequest({ runId: "run-1" }), false);

  const catalogue: unknown = JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8"));
  assert.ok(typeof catalogue === "object" && catalogue !== null && "declarations" in catalogue);
  assert.ok(Array.isArray(catalogue.declarations));
  const decl = catalogue.declarations.find(
    (d): d is { readonly id: string; readonly input: string } =>
      typeof d === "object" && d !== null && "id" in d && d.id === "recovery.ingestJournal.v1",
  );
  assert.equal(decl?.input, "urn:factory:recovery:IngestRequest:1");
});

// Why: quarantine drives detect, contain and clear transitions; targets identify (kind, id, version)
// in a closed shape, ruleId is a short lowercase identifier without dots, clear references stored
// evidence instead of free text, and detect with neither targets nor outside copies is refused.
test("QuarantineRequest validates versioned targets, tight ruleId, evidence-referenced clear, and non-empty detect", () => {
  const target = { kind: "ledger_entry", id: "ev-1", version: "1" };
  const detectTargets = {
    variant: "detect",
    projectId: "proj-1",
    detectionId: "det-1",
    ruleId: "anthropic-oauth-token",
    targets: [target],
    outsideCopies: [],
    causation: CAUSATION,
  };
  const detectOutside = { ...detectTargets, targets: [], outsideCopies: ["copy-1"] };
  const detectEmpty = { ...detectTargets, targets: [], outsideCopies: [] };
  const contain = { variant: "contain", projectId: "proj-1", detectionId: "det-1", causation: CAUSATION };
  const clear = {
    variant: "clear",
    projectId: "proj-1",
    detectionId: "det-1",
    approvalId: "app-1",
    reasonRef: "ev-clear-1",
    causation: CAUSATION,
  };

  assert.equal(validateQuarantineRequest(detectTargets), true);
  assert.deepEqual(checkRules(detectTargets), []);
  assert.equal(validateQuarantineRequest(detectOutside), true);
  assert.deepEqual(checkRules(detectOutside), []);
  assert.equal(validateQuarantineRequest(detectEmpty), true);
  assert.deepEqual(
    checkRules(detectEmpty).map((v) => v.rule),
    ["quarantine-targets"],
  );
  // Bare IDs, missing version, or open extra fields on targets are rejected.
  assert.equal(validateQuarantineRequest({ ...detectTargets, targets: ["ev-1"] }), false);
  assert.equal(validateQuarantineRequest({ ...detectTargets, targets: [{ kind: "artifact", id: "art-1" }] }), false);
  assert.equal(validateQuarantineRequest({ ...detectTargets, targets: [{ ...target, extra: "nope" }] }), false);
  // Token-shaped or dotted ruleId is rejected.
  assert.equal(validateQuarantineRequest({ ...detectTargets, ruleId: "ya29.abcdefghijklmnopqrst" }), false);
  assert.equal(validateQuarantineRequest({ ...detectTargets, ruleId: "RuleWithCaps" }), false);

  assert.equal(validateQuarantineRequest(contain), true);
  assert.equal(validateQuarantineRequest(clear), true);
  assert.equal(validateQuarantineRequest({ ...clear, approvalId: undefined }), false);
  // Free-text prose clearance reason is rejected.
  assert.equal(
    validateQuarantineRequest({
      variant: "clear",
      projectId: "proj-1",
      detectionId: "det-1",
      approvalId: "app-1",
      reason: "Confirmed synthetic test fixture",
      causation: CAUSATION,
    }),
    false,
  );
  assert.equal(validateQuarantineRequest({ ...clear, reasonRef: "free text prose" }), false);
});

// Why: tombstoning a ledger entry requires a T3 approval bound to the detection and entry;
// a request without approvalId or using the old citationRef must fail schema validation.
test("TombstoneRequest requires approvalId and rejects missing approvalId", () => {
  const valid = {
    projectId: "proj-1",
    detectionId: "det-1",
    entryId: "ev-1",
    approvalId: "app-1",
    reasonCode: "secret_leak",
    causation: CAUSATION,
  };
  assert.equal(validateTombstoneRequest(valid), true);
  const { approvalId: _omitted, ...withoutApproval } = valid;
  assert.equal(validateTombstoneRequest(withoutApproval), false);
});

// Why: rotation verification checks the verified outcome of a credential rotation human step.
test("RotationVerificationRequest carries projectId, detectionId, humanStepId and causation", () => {
  const valid = {
    projectId: "proj-1",
    detectionId: "det-1",
    humanStepId: "step-1",
    causation: CAUSATION,
  };
  assert.equal(validateRotationVerificationRequest(valid), true);
  const { humanStepId: _omitted, ...missingStep } = valid;
  assert.equal(validateRotationVerificationRequest(missingStep), false);
});

// Why: workflow routing and tombstone loops read state, affectedRunIds, remaining entries and rotation
// outcome from RemediationDisposition; still_active is valid only in contained, and nothing may remain
// from tombstoned onward.
test("RemediationDisposition enforces state compatibility over every combination of state, rotation and remaining", () => {
  const states = [
    "clean",
    "quarantined",
    "contained",
    "rotated_verified",
    "tombstoned",
    "derived_rebuilt",
    "closed",
    "cleared_false_positive",
  ] as const;
  const rotations = [undefined, "verified", "still_active"] as const;
  const remainings = [[], ["ev-1"]] as const;
  const noRemainingStates = new Set<string>(["tombstoned", "derived_rebuilt", "closed"]);

  for (const state of states) {
    for (const rotation of rotations) {
      for (const remaining of remainings) {
        const value = {
          remediationId: "rem-1",
          state,
          completedAt: "2026-12-22T10:00:00.000Z",
          affectedRunIds: ["run-1"],
          remaining,
          ...(rotation !== undefined ? { rotation } : {}),
        };
        assert.equal(validateRemediationDisposition(value), true, `${state}/${String(rotation)}/${remaining.length}`);
        const expectedViolations =
          (rotation === "still_active" && state !== "contained" ? 1 : 0) +
          (remaining.length > 0 && noRemainingStates.has(state) ? 1 : 0);
        const violations = checkRules(value);
        assert.equal(
          violations.length,
          expectedViolations,
          `${state}/${String(rotation)}/remaining=${remaining.length}: got ${JSON.stringify(violations)}`,
        );
        for (const v of violations) assert.equal(v.rule, "remediation-disposition");
      }
    }
  }

  assert.equal(
    validateRemediationDisposition({
      remediationId: "rem-1",
      state: "applied",
      completedAt: "2026-12-22T10:00:00.000Z",
      affectedRunIds: [],
      remaining: [],
    }),
    false,
  );
});

// Why: owner leak notification consumes factory.remediation.secret_detected.v1 with no secret content
// and a registered lowercase ruleId that cannot match a token.
test("SecretDetectedEvent rejects token-shaped ruleId and is published in catalogue.json and asyncapi.v1.json", () => {
  assert.equal(
    validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "anthropic-oauth-token", targetCount: 2 }),
    true,
  );
  assert.equal(
    validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "ya29.abcdefghijklmnopqrst", targetCount: 1 }),
    false,
  );
  assert.equal(validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "UpperCase", targetCount: 1 }), false);
  assert.equal(validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "a".repeat(49), targetCount: 1 }), false);
  assert.equal(
    validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "anthropic-oauth-token", targetCount: -1 }),
    false,
  );

  const catalogue: unknown = JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8"));
  assert.ok(typeof catalogue === "object" && catalogue !== null && "events" in catalogue);
  assert.ok(Array.isArray(catalogue.events));
  const ev = catalogue.events.find(
    (e): e is { readonly type: string; readonly data: string } =>
      typeof e === "object" && e !== null && "type" in e && e.type === "factory.remediation.secret_detected.v1",
  );
  assert.equal(ev?.data, "urn:factory:remediation:SecretDetectedEvent:1");
});

// Why: RunWorkflow records a run's summary via context.recordSummary.v1 using the run ID as retry identity.
test("context.recordSummary.v1 is declared in ./temporal and validates input and output", async () => {
  assert.deepEqual(activities["context.recordSummary.v1"], {
    kind: "activity",
    name: "context.recordSummary.v1",
    execution: "control",
  });

  const rawInput: unknown = {
    projectId: "proj-1",
    runId: "run-1",
    outcome: { variant: "completed", runId: "run-1", resultRef: "art-1" },
  };
  assert.ok(validateRecordSummaryRequest(rawInput));
  assert.equal(validateRecordSummaryResult({ summaryId: "sum-1" }), true);
  assert.equal(validateRecordSummaryResult({}), false);

  const wrapped = implementActivity(activities["context.recordSummary.v1"], async () => ({ summaryId: "sum-1" }));
  const result = await wrapped.run(rawInput);
  assert.deepEqual(result, { summaryId: "sum-1" });

  const invokeRaw: (input: unknown) => Promise<unknown> = wrapped.run as (input: unknown) => Promise<unknown>;
  await assert.rejects(
    () => invokeRaw({ projectId: "proj-1", runId: "run-1" }),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );

  const mismatched = {
    projectId: "proj-1",
    runId: "run-1",
    outcome: { variant: "completed", runId: "run-2", resultRef: "art-2" },
  };
  assert.equal(validateRecordSummaryRequest(mismatched), true);
  assert.deepEqual(
    checkRules(mismatched).map((v) => v.rule),
    ["summary-run-bound"],
  );
  await assert.rejects(
    () => invokeRaw(mismatched),
    (err: unknown) => err instanceof ActivityContractError && err.code === "invalid_request",
  );
});
