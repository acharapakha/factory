// The work domain's entry: its machines' transition functions, their state and event types, the effects
// they ask for, routing with its edge counters, lineage depth and the wait-for cycle check. All pure.

export type { InvalidTransition } from "@acharapakha/factory-contracts/kernel";
export {
  type AdmissionRejection,
  type AdmittedItem,
  admit,
  type IntakeRecord,
  type ItemManifestRef,
} from "./admission.ts";
export { changeSize, isBigChange, isSecondReviewer, secondReviewer } from "./change-size.ts";
export { type CheckInActionEvent, type CheckInActionState, checkInActionTransition } from "./check-in-action.ts";
export { type CheckInTriggerEvent, type CheckInTriggerState, checkInTriggerTransition } from "./check-in-trigger.ts";
export {
  type DelegationEvent,
  type DelegationRefusal,
  type DelegationState,
  delegationDefaults,
  delegationReviewStage,
  delegationStage,
  delegationTransition,
} from "./delegation.ts";
export type {
  CheckInScope,
  FollowUpProposal,
  HoldReason,
  IntakeRecordRef,
  LinkedOutcomeSignal,
  LinkedResume,
  PlanRejection,
  TraversalRef,
  WorkEffect,
  WorkFact,
} from "./effects.ts";
export { type FollowUpEvent, type FollowUpState, followUpTransition, type SpawnRefusal } from "./follow-up.ts";
export { type IntakeEvaluation, type IntakeEvent, type IntakeState, intakeTransition } from "./intake-record.ts";
export { decideItemEnd, type ItemEvent, type ItemState, itemTransition, type WorkTypeRef } from "./item.ts";
export { kindOfWork } from "./kind.ts";
export {
  addWaitForEdge,
  childLineageDepth,
  type DepthExceeded,
  type WaitCycle,
  type WaitForEdge,
} from "./lineage.ts";
export {
  assessCandidate,
  isPlanTitle,
  isReadOnlyWorkType,
  type LocalCandidateState,
  orderCandidates,
  selectLabeledWorkType,
} from "./readiness.ts";
export {
  type ChosenBy,
  candidateEdges,
  type EdgeCounters,
  type EdgeExtension,
  type EdgeTaken,
  type FindingDisposition,
  type NoEdgeForSpawn,
  type NotACandidate,
  type RemediationDisposition,
  type ResolvedRoutingOutcome,
  type RouteDecision,
  type RouteInput,
  type RoutingOutcome,
  resolveRoutingOutcome,
  route,
  type ShipOperationDisposition,
  type SpawnDecision,
  type SpawnInput,
  type SpawnIntent,
  type SpawnTaken,
  type SpawnTarget,
  spawnOnAsk,
  type TraversalSignals,
  type WorkEdge,
} from "./routing.ts";
export { type StageEvent, type StageState, stageTransition, type TraversalOutcome } from "./stage-traversal.ts";
export { readSuggestions, type Suggestion } from "./suggestions.ts";
export { type TaskEvent, type TaskFailure, type TaskOutcome, type TaskState, taskTransition } from "./task.ts";
export { type DeepReadonly, type DefinitionError, type ValidWorkType, validateWorkType } from "./work-type.ts";
