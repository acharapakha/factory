import { describe, expect, it } from "bun:test";
import {
  type SecretRemediationEvent,
  type SecretRemediationState,
  secretRemediationTransition,
} from "../packages/domain/ledger/src/index.ts";
import { DIGEST_A, DIGEST_B, OWNER_ACTOR, PROJECT_ID } from "../packages/domain/ledger/tests/fixtures.ts";
import { incident } from "../packages/domain/work/tests/pack.ts";

describe("secret incident", () => {
  // An approved empty case must still finish after a restart.
  it("the incident work type routes an approved empty case to close after rebuilding", () => {
    const rotation = {
      projectId: PROJECT_ID,
      detectionId: "11111111-1111-4111-8111-111111111111",
      rotationEvidenceDigest: DIGEST_A,
    };
    const lockedCase = { ...rotation, affectedEntryIds: [] };
    let state: SecretRemediationState = { tag: "clean" };
    function apply(event: SecretRemediationEvent) {
      const result = secretRemediationTransition({ ...state, lockedCase }, event);
      if (!result.ok) expect.unreachable(`${event.type} from ${state.tag}`);
      state = result.value.state;
      return state.tag;
    }

    const flow = incident();
    expect(apply({ type: "detected" })).toBe("quarantined");
    flow.advance("triage_quarantine", "contain");
    expect(apply({ type: "contain" })).toBe("contained");
    flow.advance("contain", "rotate");
    flow.checkpoint("rotate", "rotation_confirmed");
    flow.advance("rotate", "verify_rotation");
    expect(apply({ type: "rotation_verified" })).toBe("rotated_verified");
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
    expect(apply({ type: "nothing_to_tombstone", approval })).toBe("nothing_to_tombstone");
    flow.checkpoint("tombstone_and_rebuild", "tombstone_t3_approved");
    expect(apply({ type: "rebuild_done" })).toBe("derived_rebuilt");
    flow.output("tombstone_and_rebuild", "remediation_rebuild_record");
    const rebuilt = flow.advance("tombstone_and_rebuild", "close");
    if (rebuilt.edge.edgeId !== "tombstone_passed") expect.unreachable();
    if (rebuilt.edge.onOutcome !== "passed") expect.unreachable();

    const remediation = apply({ type: "close" });
    if (remediation !== "closed") expect.unreachable();
    flow.output("close", "incident_closure");
    flow.finish("close", "resolved", true, { findings: [], remediation });
  });
});
