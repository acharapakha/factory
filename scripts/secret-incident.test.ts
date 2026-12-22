import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type SecretRemediationEvent,
  type SecretRemediationState,
  secretRemediationTransition,
} from "../packages/domain-ledger/src/index.ts";
import { DIGEST_A, DIGEST_B, OWNER_ACTOR, PROJECT_ID } from "../packages/domain-ledger/tests/fixtures.ts";
import { incident } from "../packages/domain-work/tests/pack.ts";

test("the incident work type routes an approved empty case to close after rebuilding", () => {
  const rotation = {
    projectId: PROJECT_ID,
    detectionId: "11111111-1111-4111-8111-111111111111",
    rotationEvidenceDigest: DIGEST_A,
  };
  const lockedCase = { ...rotation, affectedEntryIds: [] };
  let state: SecretRemediationState = { tag: "clean" };
  function apply(event: SecretRemediationEvent) {
    const result = secretRemediationTransition({ ...state, lockedCase }, event);
    assert.ok(result.ok, `${event.type} from ${state.tag}`);
    state = result.value.state;
    return state.tag;
  }

  const flow = incident();
  assert.equal(apply({ type: "detected" }), "quarantined");
  flow.advance("triage_quarantine", "contain");
  assert.equal(apply({ type: "contain" }), "contained");
  flow.advance("contain", "rotate");
  flow.checkpoint("rotate", "rotation_confirmed");
  flow.advance("rotate", "verify_rotation");
  assert.equal(apply({ type: "rotation_verified" }), "rotated_verified");
  flow.output("verify_rotation", "rotation_verification");
  flow.advance("verify_rotation", "tombstone_and_rebuild");

  const approval = {
    ...rotation,
    approvalId: "approval-1",
    stepScopeDigest: DIGEST_B,
    tag: "approved",
    approver: OWNER_ACTOR,
    riskTier: "T3",
    stepUpVerified: true,
    entryIds: [],
  } as const;
  assert.equal(apply({ type: "nothing_to_tombstone", approval }), "nothing_to_tombstone");
  flow.checkpoint("tombstone_and_rebuild", "tombstone_t3_approved");
  assert.equal(apply({ type: "rebuild_done" }), "derived_rebuilt");
  flow.output("tombstone_and_rebuild", "remediation_rebuild_record");
  const rebuilt = flow.advance("tombstone_and_rebuild", "close");
  assert.equal(rebuilt.edge.edgeId, "tombstone_passed");
  assert.equal(rebuilt.edge.onOutcome, "passed");

  const remediation = apply({ type: "close" });
  assert.equal(remediation, "closed");
  flow.output("close", "incident_closure");
  flow.finish("close", "resolved", true, { findings: [], remediation });
});
