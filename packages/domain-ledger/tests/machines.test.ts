// Black-box tests for the four state machines owned by domain-ledger: entry_standing,
// evidence_submission, ledger_entry_visibility, and secret_remediation.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  entryStandingTransition,
  evidenceSubmissionTransition,
  ledgerEntryVisibilityTransition,
  type SecretRemediationEvent,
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

  const skip = secretRemediationTransition({ ...q.value.state, lockedCase: tombstonedCase }, { type: "tombstone_t3" });
  assert.equal(skip.ok, false);

  const contained = secretRemediationTransition(q.value.state, { type: "contain" });
  assert.ok(contained.ok);
  const rotated = secretRemediationTransition(contained.value.state, { type: "rotation_verified" });
  assert.ok(rotated.ok);
  const tombstoned = secretRemediationTransition(
    { ...rotated.value.state, lockedCase: tombstonedCase },
    { type: "tombstone_t3" },
  );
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
const tombstonedCase = {
  ...rotation,
  affectedEntryIds: ["entry-1", "entry-2"],
  tombstonedEntryIds: ["entry-1", "entry-2"],
};

// Why: the owner spends one approval even when there is no entry to erase.
test("secretRemediationTransition consumes one empty-set approval", () => {
  const decision = secretRemediationTransition(verified, empty);
  assert.ok(decision.ok);
  assert.equal(decision.value.state.tag, "nothing_to_tombstone");
  assert.deepEqual(decision.value.effects, [
    { kind: "consume_invocation", invocation: { approvalId: approval.approvalId, stepScopeDigest: DIGEST_B } },
  ]);
});

test("secretRemediationTransition requires verified rotation for an empty decision", () => {
  for (const tag of ["clean", "quarantined", "contained", "cleared_false_positive"] as const) {
    assert.equal(secretRemediationTransition({ ...verified, tag }, empty).ok, false, tag);
  }
});

test("secretRemediationTransition permits only the next step supported by the locked case", () => {
  const cases = {
    empty: { lockedCase: verified.lockedCase },
    pending: { lockedCase: { ...tombstonedCase, tombstonedEntryIds: ["entry-1"] } },
    tombstoned: { lockedCase: tombstonedCase },
    unknown: {},
  };
  const events = {
    detected: { type: "detected" },
    contain: { type: "contain" },
    rotation_verified: { type: "rotation_verified" },
    tombstone_t3: { type: "tombstone_t3" },
    rebuild_done: { type: "rebuild_done" },
    close: { type: "close" },
    owner_clear_t2: { type: "owner_clear_t2" },
    rotation_human_step: { type: "rotation_human_step" },
    nothing_to_tombstone: empty,
    affected_entries_found: { type: "affected_entries_found" },
  } satisfies { [Type in SecretRemediationEvent["type"]]: SecretRemediationEvent & { type: Type } };

  // Pending entries in rotated_verified need per-entry tombstones before the activity can advance.
  // An empty snapshot cannot enter tombstoned because affected entries are append-only.
  const expected = [
    {
      tag: "rotated_verified",
      empty: ["nothing_to_tombstone -> nothing_to_tombstone"],
      pending: [],
      tombstoned: ["tombstone_t3 -> tombstoned"],
      unknown: [],
    },
    {
      tag: "nothing_to_tombstone",
      empty: ["rebuild_done -> derived_rebuilt"],
      pending: ["affected_entries_found -> rotated_verified"],
      tombstoned: ["rebuild_done -> derived_rebuilt"],
      unknown: [],
    },
    {
      tag: "tombstoned",
      empty: [],
      pending: ["affected_entries_found -> rotated_verified"],
      tombstoned: ["rebuild_done -> derived_rebuilt"],
      unknown: [],
    },
    {
      tag: "derived_rebuilt",
      empty: ["close -> closed"],
      pending: ["affected_entries_found -> rotated_verified"],
      tombstoned: ["close -> closed"],
      unknown: [],
    },
    { tag: "closed", empty: [], pending: [], tombstoned: [], unknown: [] },
  ] as const;
  const actual = expected.map(({ tag }) => ({
    tag,
    ...Object.fromEntries(
      Object.entries(cases).map(([name, snapshot]) => [
        name,
        Object.values(events).flatMap((event) => {
          const result = secretRemediationTransition({ tag, ...snapshot }, event);
          return result.ok ? [`${event.type} -> ${result.value.state.tag}`] : [];
        }),
      ]),
    ),
  }));
  assert.deepEqual(actual, expected);
});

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
