import {
  type ActorRef,
  type ApprovalScope,
  type Digest,
  formats,
  type ProjectId,
  validateActorRef,
  validateDigest,
  validateId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import { isHumanOwner } from "./authority.ts";
import {
  type EntryStandingEventType,
  type EntryStandingTag,
  entryStandingStep,
} from "./machines/entry_standing.generated.ts";
import {
  type EvidenceSubmissionEventType,
  type EvidenceSubmissionTag,
  evidenceSubmissionStep,
} from "./machines/evidence_submission.generated.ts";
import {
  type LedgerEntryVisibilityEventType,
  type LedgerEntryVisibilityTag,
  ledgerEntryVisibilityStep,
} from "./machines/ledger_entry_visibility.generated.ts";
import {
  type SecretRemediationEventType,
  type SecretRemediationTag,
  secretRemediationStep,
} from "./machines/secret_remediation.generated.ts";

/** Rejection returned when a state does not accept an event. */
export type InvalidTransition = "invalid_transition";

export interface EntryStandingState {
  readonly tag: EntryStandingTag;
}

export interface EntryStandingEvent {
  readonly type: EntryStandingEventType;
}

export type EntryStandingEffect = { readonly kind: "flag_dispute" };

/** Applies one event to `entry_standing`, emitting `flag_dispute` on every `disputed` self-loop. */
export const entryStandingTransition: Transition<
  EntryStandingState,
  EntryStandingEvent,
  EntryStandingEffect,
  InvalidTransition
> = (state, event) => {
  const hit = entryStandingStep(state.tag, event.type, () => false);
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  const effects: readonly EntryStandingEffect[] = event.type === "disputed" ? [{ kind: "flag_dispute" }] : [];
  return ok({ state: { tag: hit.to }, effects });
};

export interface EvidenceSubmissionState {
  readonly tag: EvidenceSubmissionTag;
}

export interface EvidenceSubmissionEvent {
  readonly type: EvidenceSubmissionEventType;
}

/** Applies one event to `evidence_submission`. */
export const evidenceSubmissionTransition: Transition<
  EvidenceSubmissionState,
  EvidenceSubmissionEvent,
  never,
  InvalidTransition
> = (state, event) => {
  const hit = evidenceSubmissionStep(state.tag, event.type, () => false);
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok({ state: { tag: hit.to }, effects: [] });
};

export interface LedgerEntryVisibilityState {
  readonly tag: LedgerEntryVisibilityTag;
}

export interface LedgerEntryVisibilityEvent {
  readonly type: LedgerEntryVisibilityEventType;
}

/** Applies one event to `ledger_entry_visibility`. */
export const ledgerEntryVisibilityTransition: Transition<
  LedgerEntryVisibilityState,
  LedgerEntryVisibilityEvent,
  never,
  InvalidTransition
> = (state, event) => {
  const hit = ledgerEntryVisibilityStep(state.tag, event.type, () => false);
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok({ state: { tag: hit.to }, effects: [] });
};

interface VerifiedRotation {
  readonly projectId: ProjectId;
  readonly detectionId: string;
  readonly rotationEvidenceDigest: Digest;
}

export interface SecretRemediationState {
  readonly tag: SecretRemediationTag;
  /** All stored ledger marks re-read under the case lock, including any already handled. */
  readonly lockedCase?: VerifiedRotation & { readonly affectedEntryIds: readonly string[] };
}

interface InvocationKey {
  readonly approvalId: string;
  readonly stepScopeDigest: Digest;
}

/** Trusted facts resolved from the stored approval and its bound targets. */
interface RemediationApproval extends VerifiedRotation, InvocationKey {
  readonly tag: "approved" | "consumed";
  readonly approver: ActorRef;
  readonly riskTier: ApprovalScope["riskTier"];
  readonly stepUpVerified: boolean;
  readonly entryIds: readonly string[];
}

export type SecretRemediationEvent =
  | { readonly type: Exclude<SecretRemediationEventType, "nothing_to_tombstone"> }
  | { readonly type: "nothing_to_tombstone"; readonly approval: RemediationApproval };

function emptySetApproved(state: SecretRemediationState, event: SecretRemediationEvent): boolean {
  const current = state.lockedCase;
  if (event.type !== "nothing_to_tombstone" || !current) return false;
  const { approval } = event;
  return (
    Array.isArray(current.affectedEntryIds) &&
    current.affectedEntryIds.length === 0 &&
    approval?.tag === "approved" &&
    validateId(approval.approvalId) &&
    validateDigest(approval.stepScopeDigest) &&
    approval.riskTier === "T3" &&
    approval.stepUpVerified === true &&
    validateActorRef(approval.approver) &&
    isHumanOwner(approval.approver) &&
    validateProjectId(current.projectId) &&
    approval.projectId === current.projectId &&
    typeof current.detectionId === "string" &&
    formats.uuid(current.detectionId) &&
    approval.detectionId === current.detectionId &&
    validateDigest(current.rotationEvidenceDigest) &&
    approval.rotationEvidenceDigest === current.rotationEvidenceDigest &&
    Array.isArray(approval.entryIds) &&
    approval.entryIds.length === 0
  );
}

/** The interpreter consumes the approval in the same transaction as the decision. */
export type SecretRemediationEffect = { readonly kind: "consume_invocation"; readonly invocation: InvocationKey };

/** Applies one event to `secret_remediation`. */
export const secretRemediationTransition: Transition<
  SecretRemediationState,
  SecretRemediationEvent,
  SecretRemediationEffect,
  InvalidTransition
> = (state, event) => {
  const hit = secretRemediationStep(
    state.tag,
    event.type,
    (guard) => guard === "empty_set_approved" && emptySetApproved(state, event),
  );
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  const effects: SecretRemediationEffect[] = [];
  if (event.type === "nothing_to_tombstone") {
    const { approvalId, stepScopeDigest } = event.approval;
    effects.push({ kind: "consume_invocation", invocation: { approvalId, stepScopeDigest } });
  }
  return ok({ state: { tag: hit.to }, effects });
};
