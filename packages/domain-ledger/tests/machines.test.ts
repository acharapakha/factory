// Black-box tests for the four state machines owned by domain-ledger: entry_standing,
// evidence_submission, ledger_entry_visibility, and secret_remediation.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  entryStandingTransition,
  evidenceSubmissionTransition,
  ledgerEntryVisibilityTransition,
  secretRemediationTransition,
} from "@acharapakha/factory-domain-ledger";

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
  const rebuilt = secretRemediationTransition(tombstoned.value.state, { type: "rebuild_done" });
  assert.ok(rebuilt.ok);
  const closed = secretRemediationTransition(rebuilt.value.state, { type: "close" });
  assert.ok(closed.ok);
  assert.equal(closed.value.state.tag, "closed");
});
