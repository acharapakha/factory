// Black-box tests for the four state machines owned by domain-ledger: entry_standing,
// evidence_submission, ledger_entry_visibility, and secret_remediation.

import { describe, expect, it } from "bun:test";
import {
  entryStandingTransition,
  evidenceSubmissionTransition,
  ledgerEntryVisibilityTransition,
  type SecretRemediationEvent,
  secretRemediationTransition,
} from "@acharapakha/factory-domain/ledger";
import { DIGEST_A, DIGEST_B, OTHER_PROJECT_ID, OWNER_ACTOR, PROJECT_ID, RUN_ACTOR } from "./fixtures.ts";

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

describe("machines", () => {
  // Why: entry_standing emits flag_dispute on every disputed self-loop and refuses non-owner
  // transitions out of user_confirmed and all transitions out of final states.
  it("entryStandingTransition enforces owner protection and emits flag_dispute", () => {
    const s1 = entryStandingTransition({ tag: "unrecorded" }, { type: "record_owner" });
    if (!s1.ok) expect.unreachable();
    if (s1.value.state.tag !== "user_confirmed") expect.unreachable();
    expect(s1.value.effects).toStrictEqual([]);

    const disputed = entryStandingTransition(s1.value.state, { type: "disputed" });
    if (!disputed.ok) expect.unreachable();
    if (disputed.value.state.tag !== "user_confirmed") expect.unreachable();
    expect(disputed.value.effects).toStrictEqual([{ kind: "flag_dispute" }]);

    const blockedCheck = entryStandingTransition(s1.value.state, { type: "check_failed" });
    if (blockedCheck.ok !== false) expect.unreachable();
    if (blockedCheck.error.rejected !== "invalid_transition") expect.unreachable();

    const superseded = entryStandingTransition(s1.value.state, { type: "owner_replaces" });
    if (!superseded.ok) expect.unreachable();
    if (superseded.value.state.tag !== "superseded") expect.unreachable();

    const afterFinal = entryStandingTransition(superseded.value.state, { type: "disputed" });
    if (afterFinal.ok !== false) expect.unreachable();
  });

  // Why: evidence_submission moves allocated -> buffered -> committed/conflict/rejected and allows
  // retry from unavailable back to allocated, while final states refuse further events.
  it("evidenceSubmissionTransition drives the submission lifecycle", () => {
    const buffered = evidenceSubmissionTransition({ tag: "allocated" }, { type: "db_down_journal_ok" });
    if (!buffered.ok) expect.unreachable();
    if (buffered.value.state.tag !== "buffered") expect.unreachable();

    const committed = evidenceSubmissionTransition(buffered.value.state, { type: "ingest_ok" });
    if (!committed.ok) expect.unreachable();
    if (committed.value.state.tag !== "committed") expect.unreachable();

    const afterCommit = evidenceSubmissionTransition(committed.value.state, { type: "ingest_rejected" });
    if (afterCommit.ok !== false) expect.unreachable();
  });

  // Why: ledger_entry_visibility allows false-positive lift back to visible, while tombstoned is final.
  it("ledgerEntryVisibilityTransition enforces quarantine, lift, and final tombstone", () => {
    const q = ledgerEntryVisibilityTransition({ tag: "visible" }, { type: "detection" });
    if (!q.ok) expect.unreachable();
    if (q.value.state.tag !== "quarantined") expect.unreachable();

    const lifted = ledgerEntryVisibilityTransition(q.value.state, { type: "owner_lifts_t2" });
    if (!lifted.ok) expect.unreachable();
    if (lifted.value.state.tag !== "visible") expect.unreachable();

    const q2 = ledgerEntryVisibilityTransition(lifted.value.state, { type: "detection" });
    if (!q2.ok) expect.unreachable();
    const tomb = ledgerEntryVisibilityTransition(q2.value.state, { type: "tombstone_t3" });
    if (!tomb.ok) expect.unreachable();
    if (tomb.value.state.tag !== "tombstoned") expect.unreachable();

    const liftAfterTomb = ledgerEntryVisibilityTransition(tomb.value.state, { type: "owner_lifts_t2" });
    if (liftAfterTomb.ok !== false) expect.unreachable();
  });

  // Why: secret_remediation requires quarantine -> contain -> rotation_verified -> tombstone_t3 ->
  // rebuild_done -> close, and refuses skipping directly to tombstone from quarantined.
  it("secretRemediationTransition enforces the remediation order", () => {
    const q = secretRemediationTransition({ tag: "clean" }, { type: "detected" });
    if (!q.ok) expect.unreachable();
    if (q.value.state.tag !== "quarantined") expect.unreachable();

    const skip = secretRemediationTransition(
      { ...q.value.state, lockedCase: tombstonedCase },
      { type: "tombstone_t3" },
    );
    if (skip.ok !== false) expect.unreachable();

    const contained = secretRemediationTransition(q.value.state, { type: "contain" });
    if (!contained.ok) expect.unreachable();
    const rotated = secretRemediationTransition(contained.value.state, { type: "rotation_verified" });
    if (!rotated.ok) expect.unreachable();
    const tombstoned = secretRemediationTransition(
      { ...rotated.value.state, lockedCase: tombstonedCase },
      { type: "tombstone_t3" },
    );
    if (!tombstoned.ok) expect.unreachable();
    const rebuilt = secretRemediationTransition(
      { ...tombstoned.value.state, lockedCase: tombstonedCase },
      { type: "rebuild_done" },
    );
    if (!rebuilt.ok) expect.unreachable();
    const closed = secretRemediationTransition(
      { ...rebuilt.value.state, lockedCase: tombstonedCase },
      { type: "close" },
    );
    if (!closed.ok) expect.unreachable();
    if (closed.value.state.tag !== "closed") expect.unreachable();
  });

  // Why: the owner spends one approval even when there is no entry to erase.
  it("secretRemediationTransition consumes one empty-set approval", () => {
    const decision = secretRemediationTransition(verified, empty);
    if (!decision.ok) expect.unreachable();
    if (decision.value.state.tag !== "nothing_to_tombstone") expect.unreachable();
    expect(decision.value.effects).toStrictEqual([
      { kind: "consume_invocation", invocation: { approvalId: approval.approvalId, stepScopeDigest: DIGEST_B } },
    ]);
  });

  it("secretRemediationTransition requires verified rotation for an empty decision", () => {
    for (const tag of ["clean", "quarantined", "contained", "cleared_false_positive"] as const) {
      expect(secretRemediationTransition({ ...verified, tag }, empty).ok, tag).toBe(false);
    }
  });

  it("secretRemediationTransition permits only the next step supported by the locked case", () => {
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
    expect<unknown>(actual).toStrictEqual(expected);
  });

  // Why: a grant for another target, case or rotation cannot stand in for the owner's live step-up.
  it("secretRemediationTransition checks the approval authority and exact scope", () => {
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
      expect(decision.ok, JSON.stringify(mismatch)).toBe(false);
    }
  });
});
