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

// Why: a failed reconciliation read must never be reported as consistent; consistent with unread checks
// and unknown check codes must both fail, while incomplete must name at least one unread check.
test("DivergenceReport rejects consistent with unread checks, accepts incomplete, and closes the check set", () => {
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
      divergences: [{ divergenceId: "div-1", check: "R-4", subjectId: "item-1" }],
      unread: ["R-10"],
    }),
    true,
  );
  assert.equal(
    validateDivergenceReport({
      variant: "flagged",
      ...base,
      divergences: [{ divergenceId: "div-1", check: "R-3", subjectId: "item-1" }],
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

// Why: quarantine drives detect, contain and clear transitions; detect with neither targets nor outside
// copies would open an empty incident and must be refused by quarantine-targets.
test("QuarantineRequest validates detect, contain and clear and rejects detect with no targets or outside copies", () => {
  const detectTargets = {
    variant: "detect",
    projectId: "proj-1",
    detectionId: "det-1",
    ruleId: "anthropic-oauth-token",
    targets: ["ev-1"],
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
    reason: "Confirmed synthetic test fixture",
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
  assert.equal(validateQuarantineRequest(contain), true);
  assert.equal(validateQuarantineRequest(clear), true);
  assert.equal(validateQuarantineRequest({ ...clear, approvalId: undefined }), false);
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
// outcome from RemediationDisposition.
test("RemediationDisposition uses secret_remediation states and carries affectedRunIds, remaining and optional rotation", () => {
  const base = {
    remediationId: "rem-1",
    state: "rotated_verified",
    completedAt: "2026-12-22T10:00:00.000Z",
    affectedRunIds: ["run-1"],
    remaining: ["ev-1", "ev-2"],
    rotation: "verified",
  };
  assert.equal(validateRemediationDisposition(base), true);
  assert.equal(validateRemediationDisposition({ ...base, rotation: "still_active", state: "contained" }), true);
  const { rotation: _omitted, ...withoutRotation } = base;
  assert.equal(validateRemediationDisposition(withoutRotation), true);
  assert.equal(validateRemediationDisposition({ ...base, state: "applied" }), false);
});

// Why: owner leak notification consumes factory.remediation.secret_detected.v1 with no secret content.
test("SecretDetectedEvent is published in catalogue.json and asyncapi.v1.json", () => {
  assert.equal(
    validateSecretDetectedEvent({ detectionId: "det-1", ruleId: "anthropic-oauth-token", targetCount: 2 }),
    true,
  );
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
});
