// The work domain's entry: its machines' transition functions, their state and event types, and the
// effects they ask for. Everything here is pure.

export {
  type AdmissionRejection,
  type AdmittedItem,
  admit,
  type IntakeRecord,
  type ItemManifestRef,
} from "./admission.ts";
export type {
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
export { type ItemEvent, type ItemState, itemTransition, type WorkTypeRef } from "./item.ts";
export type { InvalidTransition } from "./machine.ts";
export { type StageEvent, type StageState, stageTransition, type TraversalOutcome } from "./stage-traversal.ts";
export { type TaskEvent, type TaskFailure, type TaskOutcome, type TaskState, taskTransition } from "./task.ts";
export { type DefinitionError, type ValidWorkType, validateWorkType, type WorkTypeDefinition } from "./work-type.ts";
