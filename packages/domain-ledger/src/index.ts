// Entry ".": pure rules for evidence entries, citations, verbatim quotes, producer authority,
// derived standing, and the four ledger lifecycle machines.

export {
  type Authority,
  authorityOf,
  isHumanOwner,
  isOwnerVerbatimCitation,
  isTrustedMachine,
  OWNER_CHANNELS,
} from "./authority.ts";
export {
  type CiteInput,
  type CiteRefusal,
  cite,
  quoteOccurs,
  type SecretFindingRef,
} from "./cite.ts";
export {
  type AcceptedEntry,
  type EntryInput,
  type EntryRejection,
  type EntryResolved,
  entry,
  type ResolvedTarget,
  type ResolvedUrlSource,
} from "./entry.ts";
export {
  type EntryStandingEffect,
  type EntryStandingEvent,
  type EntryStandingState,
  type EvidenceSubmissionEvent,
  type EvidenceSubmissionState,
  entryStandingTransition,
  evidenceSubmissionTransition,
  type InvalidTransition,
  type LedgerEntryVisibilityEvent,
  type LedgerEntryVisibilityState,
  ledgerEntryVisibilityTransition,
  type SecretRemediationEffect,
  type SecretRemediationEvent,
  type SecretRemediationState,
  secretRemediationTransition,
} from "./machines.ts";
export {
  type EvaluatedFollowUp,
  isFinalStanding,
  type ResolvedCheck,
  type StandingEntryInput,
  type StandingError,
  type StandingFollowUpInput,
  type StandingResult,
  standing,
} from "./standing.ts";
