// Black-box tests for the four state machines owned by domain-ledger: entry_standing,
// evidence_submission, ledger_entry_visibility, and secret_remediation.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  entryStandingTransition,
  evidenceSubmissionTransition,
  ledgerEntryVisibilityTransition,
  type SecretRemediationState,
  secretRemediationTransition,
} from "@acharapakha/factory-domain-ledger";
import { DIGEST_A, DIGEST_B, OTHER_PROJECT_ID, OWNER_ACTOR, PROJECT_ID, RUN_ACTOR } from "./fixtures.ts";

// Why: entry_standing emits flag_dispute on every disputed self-loop and refuses non-owner
// transitions out of user_confirmed and all transitions out of final states.
test("entryStandingTransition enforces owner protection and emits flag_dispute", () => {
  const s1 = entryStandingTransition({ tag: "unrecorded" }, { type: "record_owner" });
  assert.ok(s1.ok);
  assert.equal(s1.value.state.tag, "user_confirmed");
  assert.deepEqual(s1.value.effects, []);

  const disputed = entryStandingTransition(s1.value.state, { type: "disputed" });
  assert.ok(disputed.ok);
  assert.equal(disputed.value.state.tag, "user_confirmed");
  assert.deepEqual(disputed.value.effects, [{ kind: "flag_dispute" }]);

  const blockedCheck = entryStandingTransition(s1.value.state, { type: "check_failed" });
  assert.equal(blockedCheck.ok, false);
  assert.equal(blockedCheck.error.rejected, "invalid_transition");

  const superseded = entryStandingTransition(s1.value.state, { type: "owner_replaces" });
  assert.ok(superseded.ok);
  assert.equal(superseded.value.state.tag, "superseded");

  const afterFinal = entryStandingTransition(superseded.value.state, { type: "disputed" });
  assert.equal(afterFinal.ok, false);
});

// Why: evidence_submission moves allocated -> buffered -> committed/conflict/rejected and allows
// retry from unavailable back to allocated, while final states refuse further events.
test("evidenceSubmissionTransition drives the submission lifecycle", () => {
  const buffered = evidenceSubmissionTransition({ tag: "allocated" }, { type: "db_down_journal_ok" });
  assert.ok(buffered.ok);
  assert.equal(buffered.value.state.tag, "buffered");

  const committed = evidenceSubmissionTransition(buffered.value.state, { type: "ingest_ok" });
  assert.ok(committed.ok);
  assert.equal(committed.value.state.tag, "committed");

  const afterCommit = evidenceSubmissionTransition(committed.value.state, { type: "ingest_rejected" });
  assert.equal(afterCommit.ok, false);
});

// Why: ledger_entry_visibility allows false-positive lift back to visible, while tombstoned is final.
test("ledgerEntryVisibilityTransition enforces quarantine, lift, and final tombstone", () => {
  const q = ledgerEntryVisibilityTransition({ tag: "visible" }, { type: "detection" });
  assert.ok(q.ok);
  assert.equal(q.value.state.tag, "quarantined");

  const lifted = ledgerEntryVisibilityTransition(q.value.state, { type: "owner_lifts_t2" });
  assert.ok(lifted.ok);
  assert.equal(lifted.value.state.tag, "visible");

  const q2 = ledgerEntryVisibilityTransition(lifted.value.state, { type: "detection" });
  assert.ok(q2.ok);
  const tomb = ledgerEntryVisibilityTransition(q2.value.state, { type: "tombstone_t3" });
  assert.ok(tomb.ok);
  assert.equal(tomb.value.state.tag, "tombstoned");

  const liftAfterTomb = ledgerEntryVisibilityTransition(tomb.value.state, { type: "owner_lifts_t2" });
  assert.equal(liftAfterTomb.ok, false);
});

// Why: secret_remediation requires quarantine -> contain -> rotation_verified -> tombstone_t3 ->
// rebuild_done -> close, and refuses skipping directly to tombstone from quarantined.
test("secretRemediationTransition enforces the remediation order", () => {
  const q = secretRemediationTransition({ tag: "clean" }, { type: "detected" });
  assert.ok(q.ok);
  assert.equal(q.value.state.tag, "quarantined");

  const skip = secretRemediationTransition(q.value.state, { type: "tombstone_t3" });
  assert.equal(skip.ok, false);

  const contained = secretRemediationTransition(q.value.state, { type: "contain" });
  assert.ok(contained.ok);
  const rotated = secretRemediationTransition(contained.value.state, { type: "rotation_verified" });
  assert.ok(rotated.ok);
  const tombstoned = secretRemediationTransition(rotated.value.state, { type: "tombstone_t3" });
  assert.ok(tombstoned.ok);
  const rebuilt = secretRemediationTransition(
    { ...tombstoned.value.state, lockedCase: tombstonedCase },
    { type: "rebuild_done" },
  );
  assert.ok(rebuilt.ok);
  const closed = secretRemediationTransition({ ...rebuilt.value.state, lockedCase: tombstonedCase }, { type: "close" });
  assert.ok(closed.ok);
  assert.equal(closed.value.state.tag, "closed");
});

const rotation = {
  projectId: PROJECT_ID,
  detectionId: "11111111-1111-4111-8111-111111111111",
  rotationEvidenceDigest: DIGEST_A,
};
const verified = { tag: "rotated_verified", lockedCase: { ...rotation, affectedEntryIds: [] } } as const;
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
const empty = { type: "nothing_to_tombstone", approval } as const;
const markedCase = { ...rotation, affectedEntryIds: ["entry-1"] };
const tombstonedCase = { ...markedCase, tombstonedEntryIds: ["entry-1"] };

// Why: the owner spends one approval even when there is no entry to erase. Rebuild still gates closure.
test("secretRemediationTransition consumes one empty-set approval and requires rebuild", () => {
  const decision = secretRemediationTransition(verified, empty);
  assert.ok(decision.ok);
  assert.equal(decision.value.state.tag, "nothing_to_tombstone");
  assert.deepEqual(decision.value.effects, [
    { kind: "consume_invocation", invocation: { approvalId: approval.approvalId, stepScopeDigest: DIGEST_B } },
  ]);
  assert.equal(secretRemediationTransition(decision.value.state, empty).ok, false);
  assert.equal(secretRemediationTransition(decision.value.state, { type: "close" }).ok, false);
  const rebuilt = secretRemediationTransition(
    { ...decision.value.state, lockedCase: verified.lockedCase },
    { type: "rebuild_done" },
  );
  assert.ok(rebuilt.ok);
  assert.equal(rebuilt.value.state.tag, "derived_rebuilt");
  const closed = secretRemediationTransition(
    { ...rebuilt.value.state, lockedCase: verified.lockedCase },
    { type: "close" },
  );
  assert.ok(closed.ok);
  assert.equal(closed.value.state.tag, "closed");
});

// Why: a new mark under the case lock invalidates an earlier empty selection.
test("secretRemediationTransition refuses an empty decision with affected or unknown entries", () => {
  const marked = { ...verified, lockedCase: markedCase };
  for (const state of [marked, { tag: "rotated_verified" }] as const) {
    const decision = secretRemediationTransition(state, empty);
    assert.equal(decision.ok, false);
    assert.equal(decision.error.rejected, "invalid_transition");
  }
});

test("secretRemediationTransition requires verified rotation for an empty decision", () => {
  for (const tag of ["clean", "quarantined", "contained", "cleared_false_positive"] as const) {
    assert.equal(secretRemediationTransition({ ...verified, tag }, empty).ok, false, tag);
  }
});

for (const path of [
  { event: empty, before: verified, after: verified.lockedCase, late: markedCase },
  {
    event: { type: "tombstone_t3" },
    before: { ...verified, lockedCase: tombstonedCase },
    after: tombstonedCase,
    late: { ...tombstonedCase, affectedEntryIds: ["entry-1", "entry-2"] },
  },
] as const) {
  function step(state: SecretRemediationState, event: Parameters<typeof secretRemediationTransition>[1]) {
    const result = secretRemediationTransition(state, event);
    assert.ok(result.ok, `${event.type} from ${state.tag}`);
    return result.value.state;
  }

  test(`secretRemediationTransition rechecks the locked case before rebuild and close after ${path.event.type}`, () => {
    const decided = step(path.before, path.event);
    const rebuilt = step({ ...decided, lockedCase: path.after }, { type: "rebuild_done" });
    for (const [state, event] of [
      [decided, { type: "rebuild_done" }],
      [rebuilt, { type: "close" }],
    ] as const) {
      assert.equal(secretRemediationTransition({ ...state, lockedCase: path.late }, event).ok, false, event.type);
      assert.equal(secretRemediationTransition(state, event).ok, false, event.type);
    }
  });

  test(`secretRemediationTransition returns late marks to tombstoning after ${path.event.type}`, () => {
    const decided = step(path.before, path.event);
    const rebuilt = step({ ...decided, lockedCase: path.after }, { type: "rebuild_done" });
    const found = { type: "affected_entries_found" } as const;
    for (const state of [decided, rebuilt]) {
      assert.equal(secretRemediationTransition(state, found).ok, false);
      assert.equal(secretRemediationTransition({ ...state, lockedCase: path.after }, found).ok, false);
      const reopened = step({ ...state, lockedCase: path.late }, found);
      assert.equal(reopened.tag, "rotated_verified");
      assert.equal(secretRemediationTransition({ ...reopened, lockedCase: path.late }, empty).ok, false);

      const tombstoned = step(reopened, { type: "tombstone_t3" });
      assert.equal(
        secretRemediationTransition({ ...tombstoned, lockedCase: path.late }, { type: "rebuild_done" }).ok,
        false,
      );
      // The normal tombstone activity records a freshly approved tombstone for each late entry.
      const lockedCase = { ...path.late, tombstonedEntryIds: path.late.affectedEntryIds };
      const repaired = step({ ...tombstoned, lockedCase }, { type: "rebuild_done" });
      const closed = step({ ...repaired, lockedCase }, { type: "close" });
      assert.equal(closed.tag, "closed");
      assert.equal(secretRemediationTransition({ ...closed, lockedCase: path.late }, found).ok, false);
    }
  });
}

// Why: a grant for another target, case or rotation cannot stand in for the owner's live step-up.
test("secretRemediationTransition checks the approval authority and exact scope", () => {
  for (const mismatch of [
    { stepScopeDigest: "sha256:" },
    { entryIds: ["entry-1"] },
    { projectId: OTHER_PROJECT_ID },
    { detectionId: "22222222-2222-4222-8222-222222222222" },
    { rotationEvidenceDigest: DIGEST_B },
    { approver: RUN_ACTOR },
    { riskTier: "T2" },
    { stepUpVerified: false },
    { tag: "consumed" },
  ] as const) {
    const decision = secretRemediationTransition(verified, { ...empty, approval: { ...approval, ...mismatch } });
    assert.equal(decision.ok, false, JSON.stringify(mismatch));
  }
});
