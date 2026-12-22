// generated from machines/evidence_submission.machine.json by `sim gen`; do not edit

export const EVIDENCE_SUBMISSION_STATES = [
  "allocated",
  "committed",
  "conflict",
  "buffered",
  "unavailable",
  "rejected",
] as const;
export const EVIDENCE_SUBMISSION_FINAL = [
  "committed",
  "conflict",
  "rejected",
] as const;
export const EVIDENCE_SUBMISSION_EVENTS = [
  "commit_ok",
  "same_id_same_digest_stored",
  "same_id_other_digest",
  "db_down_journal_ok",
  "db_down_same_journalled_same_digest",
  "db_down_same_journalled_other_digest",
  "db_down_journal_failing",
  "ingest_ok",
  "ingest_other_digest",
  "caller_retry_same_identity",
  "ingest_rejected",
] as const;
export const EVIDENCE_SUBMISSION_GUARDS = [] as const;

export type EvidenceSubmissionTag = (typeof EVIDENCE_SUBMISSION_STATES)[number];
export type EvidenceSubmissionEventType = (typeof EVIDENCE_SUBMISSION_EVENTS)[number];
export type EvidenceSubmissionGuard = (typeof EVIDENCE_SUBMISSION_GUARDS)[number];
export type EvidenceSubmissionTransitionId =
  | "allocated.commit_ok.committed"
  | "allocated.same_id_same_digest_stored.committed"
  | "allocated.same_id_other_digest.conflict"
  | "allocated.db_down_journal_ok.buffered"
  | "allocated.db_down_same_journalled_same_digest.buffered"
  | "allocated.db_down_same_journalled_other_digest.conflict"
  | "allocated.db_down_journal_failing.unavailable"
  | "buffered.ingest_ok.committed"
  | "buffered.ingest_other_digest.conflict"
  | "unavailable.caller_retry_same_identity.allocated"
  | "buffered.ingest_rejected.rejected";

export const EVIDENCE_SUBMISSION_INITIAL = "allocated" satisfies EvidenceSubmissionTag;

/** The state a transition id leaves. */
export type FromOf<Id> = Id extends `${infer F}.${string}.${string}` ? F : never;
/** The event a transition id fires on. */
export type EventOf<Id> = Id extends `${string}.${infer E}.${string}` ? E : never;
/** The state a transition id enters. */
export type ToOf<Id> = Id extends `${string}.${string}.${infer T}.when_${string}`
  ? T
  : Id extends `${string}.${string}.${infer T}`
    ? T
    : never;

/**
 * The transition that fires for `type` in state `tag`, or null when the state does not accept it.
 * Transitions are tried in file order; the first whose guard is true fires; an unguarded one always fires.
 */
export function evidenceSubmissionStep(
  tag: EvidenceSubmissionTag,
  type: EvidenceSubmissionEventType,
  _guard: (g: EvidenceSubmissionGuard) => boolean,
): { id: EvidenceSubmissionTransitionId; to: EvidenceSubmissionTag } | null {
  switch (tag) {
    case "allocated":
      if (type === "commit_ok") {
        return { id: "allocated.commit_ok.committed", to: "committed" };
      }
      if (type === "same_id_same_digest_stored") {
        return { id: "allocated.same_id_same_digest_stored.committed", to: "committed" };
      }
      if (type === "same_id_other_digest") {
        return { id: "allocated.same_id_other_digest.conflict", to: "conflict" };
      }
      if (type === "db_down_journal_ok") {
        return { id: "allocated.db_down_journal_ok.buffered", to: "buffered" };
      }
      if (type === "db_down_same_journalled_same_digest") {
        return { id: "allocated.db_down_same_journalled_same_digest.buffered", to: "buffered" };
      }
      if (type === "db_down_same_journalled_other_digest") {
        return { id: "allocated.db_down_same_journalled_other_digest.conflict", to: "conflict" };
      }
      if (type === "db_down_journal_failing") {
        return { id: "allocated.db_down_journal_failing.unavailable", to: "unavailable" };
      }
      return null;
    case "buffered":
      if (type === "ingest_ok") {
        return { id: "buffered.ingest_ok.committed", to: "committed" };
      }
      if (type === "ingest_other_digest") {
        return { id: "buffered.ingest_other_digest.conflict", to: "conflict" };
      }
      if (type === "ingest_rejected") {
        return { id: "buffered.ingest_rejected.rejected", to: "rejected" };
      }
      return null;
    case "unavailable":
      if (type === "caller_retry_same_identity") {
        return { id: "unavailable.caller_retry_same_identity.allocated", to: "allocated" };
      }
      return null;
    default:
      return null;
  }
}
