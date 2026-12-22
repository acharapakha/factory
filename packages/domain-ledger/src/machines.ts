import { err, ok, type Transition } from "@acharapakha/factory-kernel";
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

export interface SecretRemediationState {
  readonly tag: SecretRemediationTag;
}

export interface SecretRemediationEvent {
  readonly type: SecretRemediationEventType;
}

/** Applies one event to `secret_remediation`. */
export const secretRemediationTransition: Transition<
  SecretRemediationState,
  SecretRemediationEvent,
  never,
  InvalidTransition
> = (state, event) => {
  const hit = secretRemediationStep(state.tag, event.type, () => false);
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok({ state: { tag: hit.to }, effects: [] });
};
