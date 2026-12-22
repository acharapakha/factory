// Entry ".": the run machines as pure transition functions, their state and event types, and the fence rule.
export { type AttachSessionEvent, type AttachSessionState, attachSessionTransition } from "./attach-session.ts";
export { type LogicalTurnEvent, type LogicalTurnState, logicalTurnTransition } from "./logical-turn.ts";
export type { InvalidTransition } from "./machine.ts";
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
