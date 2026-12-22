// Public workflow types, query names, and continuation state for WorkItemWorkflow.

import type {
  AssessmentInput,
  HumanStepRefusal,
  HumanStepRequest,
  Id,
  Instant,
  OwnerCommandDisposition,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { EffectIntent } from "@acharapakha/factory-domain-effects";
import type {
  EdgeCounters,
  EdgeExtension,
  IntakeRecordRef,
  IntakeState,
  ItemState,
  StageState,
  TaskState,
} from "@acharapakha/factory-domain-work";
import type { AssignmentId, ItemId, ProjectId, RunId } from "@acharapakha/factory-kernel";

/** Read-only query returning the open recovery cursor `{ effectSeq, awaitingEvidenceIds }`. */
export const WORK_ITEM_CURSOR_QUERY = "pipeline.cursor.v1";

/** Read-only query returning the workflow's current snapshot for status and tests. */
export const WORK_ITEM_STATE_QUERY = "pipeline.state.v1";

/** One task inside a stage's execution plan. */
export interface StageTaskPlan {
  readonly taskId: AssignmentId;
  readonly role: string;
  readonly provider: string;
  readonly profileId: Id;
  readonly dependsOn?: readonly AssignmentId[];
  readonly verificationHold?: boolean;
}

/** Execution plan for a stage traversal: tasks, optional fan-out, ship effect, or human-step request. */
export interface StageExecutionPlan {
  readonly fanOut?: boolean;
  readonly tasks: readonly StageTaskPlan[];
  readonly shipOperation?: EffectIntent;
  readonly requestHumanStep?: HumanStepRequest;
}

/** Recovery cursor served by `pipeline.cursor.v1` and preserved across continue-as-new. */
export interface WorkflowCursor {
  readonly effectSeq: number;
  readonly awaitingEvidenceIds: readonly Id[];
}

/** Ordered check-in queue entry preserved across continue-as-new. */
export interface CheckInQueueItem {
  readonly dedupeKey: string;
  readonly triggerId: Id;
  readonly trigger: AssessmentInput["trigger"];
  readonly runId?: RunId;
  readonly askId?: Id;
  readonly deadlineAt?: Instant;
  readonly actionId?: Id;
}

/** Absolute timer deadline preserved across continue-as-new. */
export interface WorkflowDeadline {
  readonly kind: "observe_window" | "check_in" | "approval" | "hold";
  readonly atMs: number;
}

/** Snapshot returned by `pipeline.state.v1`. */
export interface WorkItemSnapshot {
  readonly itemState: ItemState;
  readonly intakeState: IntakeState | null;
  readonly stageState: StageState | null;
  readonly tasks: readonly TaskState[];
  readonly heldTurnSlots: number;
  readonly effectSeq: number;
  readonly awaitingEvidenceIds: readonly Id[];
  readonly openHumanSteps: readonly Id[];
  readonly edgeCounters: EdgeCounters;
  readonly extensions: readonly EdgeExtension[];
  readonly checkInQueue: readonly CheckInQueueItem[];
  readonly revocationDeferred: boolean;
  readonly lastRefusal: HumanStepRefusal | null;
  readonly continueAsNewCount: number;
}

/** Serializable state carried across stage-boundary continue-as-new. */
export interface WorkItemContinuationState {
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly correlationId: Id;
  readonly workDefinition: WorkDefinition;
  readonly stagePlans: Readonly<Record<string, StageExecutionPlan>>;
  readonly intakeState: IntakeState | null;
  readonly itemState: ItemState;
  readonly itemManifestRef: Id;
  readonly pinnedRuntimeRef: Id | null;
  readonly nextStageId: string;
  readonly traversalSeq: number;
  readonly previousRuntimeDigest: string | null;
  readonly edgeCounters: EdgeCounters;
  readonly extensions: readonly EdgeExtension[];
  readonly effectSeq: number;
  readonly awaitingEvidenceIds: readonly Id[];
  readonly openHumanSteps: readonly Id[];
  readonly committedOutputs: readonly string[];
  readonly appliedCommands: readonly { readonly commandKey: string; readonly disposition: OwnerCommandDisposition }[];
  readonly checkInQueue: readonly CheckInQueueItem[];
  readonly seenCheckInKeys: readonly string[];
  readonly deadlines: readonly WorkflowDeadline[];
  readonly lastRefusal: HumanStepRefusal | null;
  readonly observeWindowMs: number;
  readonly historySoftLimit: number;
  readonly continueAsNewCount: number;
}

export type WorkItemWorkflowInput =
  | {
      readonly kind: "start";
      readonly projectId: ProjectId;
      readonly itemId: ItemId;
      readonly workDefinition: WorkDefinition;
      readonly stagePlans: Readonly<Record<string, StageExecutionPlan>>;
      readonly intake?: {
        readonly record: IntakeRecordRef;
        readonly awaitSignal?: boolean;
        readonly lineageDepth?: number;
      };
      readonly triage?: {
        readonly confidence: number;
        readonly confidenceThreshold: number;
      };
      readonly waiters?: readonly ItemId[];
      readonly observeWindowMs?: number;
      readonly historySoftLimit?: number;
      readonly correlationId: Id;
    }
  | {
      readonly kind: "continue";
      readonly state: WorkItemContinuationState;
    };

export interface WorkItemWorkflowResult {
  readonly itemState: ItemState;
  readonly effectSeq: number;
  readonly edgeCounters: EdgeCounters;
  readonly continueAsNewCount: number;
}
