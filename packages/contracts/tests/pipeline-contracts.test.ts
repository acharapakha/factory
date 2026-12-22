import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CheckInInput,
  type CheckInReport,
  validateContract,
  validateProjectId,
  validateToolInput,
} from "../src/index.ts";

// Why: resolving a sparse report must leave omitted answers unknown, including when another answer
// is explicitly false. The assessed occurrence passes through history by ID only.
test("a sparse check-in uses the existing wire and stored shapes and keeps the report out of assessment input", () => {
  const submitted = {
    schemaVersion: 1,
    triggerId: "trigger-1",
    onTrack: false,
    evidenceRefs: [{ kind: "artifact", id: "ev-1" }],
    requestHandle: "retry-1",
  } satisfies CheckInInput;
  assert.equal(validateToolInput("check_in", submitted).ok, true);
  const { evidenceRefs, requestHandle, ...answers } = submitted;
  assert.equal(requestHandle, "retry-1");
  const projectId = "proj-1";
  assert.ok(validateProjectId(projectId));
  const report: CheckInReport = {
    ...answers,
    evidenceRefs: evidenceRefs.map((ref) => ({
      ...ref,
      projectId,
      schemaId: "urn:factory:common:Text:1",
      labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
      provenanceRef: "prov-1",
    })),
  };
  assert.equal(validateContract("urn:factory:tools:CheckInReport:1", report, { projectId }).ok, true);
  assert.equal(report.onTrack, false);
  for (const field of ["blocked", "looping", "alternativesTried", "summaryRef", "requestHandle"]) {
    assert.equal(Object.hasOwn(report, field), false, field);
  }
  const input = { projectId, itemId: "item-1", triggerId: submitted.triggerId, trigger: "every_turns" };
  const schema = "urn:factory:check-in:AssessmentInput:1";
  assert.equal(validateContract(schema, input).ok, true);
  assert.equal(validateContract(schema, { ...input, report }).ok, false);
});
