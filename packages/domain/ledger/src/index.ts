// Entry ".": pure rules for evidence entries, citations, verbatim quotes, producer authority,
// derived standing, work-context briefings, and the four ledger lifecycle machines.

export {
  type Authority,
  authorityOf,
  isHumanOwner,
  isOwnerVerbatimCitation,
  isTrustedMachine,
  OWNER_CHANNELS,
} from "./authority.ts";
export {
  assembleBriefing,
  BRIEFING_BUDGET_BYTES,
  type BriefApproval,
  type BriefEntry,
  type BriefingDepth,
  type BriefingEntryInput,
  type BriefingError,
  type BriefingHumanStepInput,
  type BriefingInput,
  type BriefingOmissionSection,
  type BriefingSummaryInput,
  type BriefLatestSummary,
  type BriefLinkedItem,
  type BriefOmission,
  type BriefTranscriptAvailability,
  type SelectedBriefing,
  selectBriefing,
} from "./briefing.ts";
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
  evidenceItemIds,
  isFinalStanding,
  type ResolvedCheck,
  type StandingEntryInput,
  type StandingError,
  type StandingFollowUpInput,
  type StandingResult,
  standing,
} from "./standing.ts";
