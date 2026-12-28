// Entry ".": the run machines as pure transition functions, their state and event types, and the fence rule.

export type { InvalidTransition } from "@acharapakha/factory-contracts/kernel";
export { type AssemblyError, type AssemblyInput, assembleSession, type ReviewWriters } from "./assemble-session.ts";
export { type AttachSessionEvent, type AttachSessionState, attachSessionTransition } from "./attach-session.ts";
export {
  type CheckInCounters,
  type CheckInObservation,
  type CheckInUpdate,
  checkInDue,
  createCheckInCounters,
  type FailureObservation,
} from "./check-in.ts";
export {
  type CredentialProbeEvent,
  type CredentialProbeRejection,
  type CredentialProbeState,
  type CredentialProbeVerdict,
  createCredentialProbe,
  credentialProbeTransition,
  type ProbeObservation,
  type ProbeTuple,
  probeOutcomeEvent,
  sameProbeTuple,
} from "./credential-probe.ts";
export { type LogicalTurnEvent, type LogicalTurnState, logicalTurnTransition } from "./logical-turn.ts";
export {
  type SessionPreparationEventType,
  type SessionPreparationTag,
  sessionPreparationStep,
} from "./machines/session_preparation.generated.ts";
export {
  type ModelProfile,
  nextProfile,
  type ProfileCandidateFacts,
  type ProfileChoice,
  type ProfileSelection,
  type ProfileSelectionError,
  type ProfileSelectionInput,
  type ProfileSkipReason,
  parseWireInstant,
  profileRetryDelayMs,
  type RequiredCapabilities,
  type RoleBinding,
  type RuntimeCapabilityFacts,
  type SkippedProfile,
} from "./next-profile.ts";
export { createProgressWatch, hasProgressWarning, observeProgress } from "./progress-watch.ts";
export {
  applyProviderHealthEvents,
  createProviderHealth,
  type ProviderHealthEffect,
  type ProviderHealthEvent,
  type ProviderHealthFacts,
  type ProviderHealthRejection,
  type ProviderHealthState,
  providerHealthTransition,
} from "./provider-health.ts";
export {
  type Continuation,
  type ContinuationRefused,
  continuation,
  type RecoveringRun,
  type RecoveryCapabilities,
  type RecoveryPlan,
  type RecoveryRefused,
  type RecoverySession,
  recoveryPlan,
  type TurnJournal,
} from "./recovery.ts";
export { holdsTurnSlot, type RunEvent, type RunFailure, type RunState, runTransition } from "./run.ts";
export { isCurrent, type RunFenceEvent, type RunFenceState, runFenceTransition } from "./run-fence.ts";
export {
  classifyRuntimeError,
  type RuntimeErrorClass,
  type RuntimeErrorClassification,
  type RuntimeErrorReport,
  type RuntimeFailureKind,
  type SubmissionPhase,
  type TurnLossStep,
} from "./runtime-error.ts";
export { type OpenTicket, orderWriters } from "./share-writers.ts";
export {
  type RecoveryCause,
  type TurnExecutionEvent,
  type TurnExecutionState,
  turnExecutionTransition,
} from "./turn-execution.ts";
export type {
  AbandonReason,
  Fence,
  FenceBumpReason,
  FenceReason,
  Interrupt,
  LogicalTurn,
  RunsEffect,
  TurnOutcome,
} from "./types.ts";
