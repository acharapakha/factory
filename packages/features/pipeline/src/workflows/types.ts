// What WorkItemWorkflow takes, keeps and shows. Its whole state is one plain JSON object, so
// continue-as-new carries all of it and a new field cannot be forgotten.

import type {
  BoundIntakeSignal,
  CheckInOccurrence,
  HumanStepRefusal,
  HumanStepRequest,
  HumanStepRequestedSignal,
  Id,
  MigrationDisposition,
  MigrationRequest,
  OwnerCommand,
  OwnerCommandDisposition,
  PipelineApprovalResolved,
  RecordAcceptedInput,
  RoundFailure,
  RoundHistory,
  RunStart,
  StageBinding,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, Instant, ItemId, ProjectId, RunId } from "@acharapakha/factory-contracts/kernel";
import type { OperationPlan } from "@acharapakha/factory-domain/effects";
import type {
  EdgeCounters,
  IntakeRecordRef,
  IntakeState,
  ItemState,
  StageState,
  TaskState,
} from "@acharapakha/factory-domain/work";
import type { EndReason } from "./reasons.ts";

/** Query: the open recovery cursor. */
export const WORK_ITEM_CURSOR_QUERY = "pipeline.cursor.v1";
/** Query: the workflow's state, for status and tests. */
export const WORK_ITEM_STATE_QUERY = "pipeline.state.v1";

export type TaskPlan = (
  | { readonly provider: string; readonly profileId: Id; readonly role?: never }
  | { readonly role: string; readonly provider?: never; readonly profileId?: never }
) & {
  readonly taskId: AssignmentId;
  readonly roleMode: RunStart["roleMode"];
  readonly dependsOn?: readonly AssignmentId[];
  /** A setup step only a human can do, asked for when the task starts, until it is settled. */
  readonly humanSetup?: HumanStepRequest["origin"];
};

export interface StagePlan {
  /** A stage with `ship_gate` ships: its operation is planned once the work exists, at every pass. */
  readonly gates: StageBinding["gates"];
  readonly tasks: readonly TaskPlan[];
  /** The stage plans its tasks before running them. */
  readonly fanOut?: boolean;
  /** How long the stage's runs may take in all. Then they are ended and the stage fails. Absent: no limit. */
  readonly timeLimitMs?: number;
}

interface ItemConfig {
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly correlationId: Id;
  readonly workDefinition: WorkDefinition;
  readonly stagePlans: Readonly<Record<string, StagePlan>>;
  readonly lineageDepth: number;
  readonly riskRef: Id;
  /**
   * How sure triage is of the work type; below the threshold the item waits in `awaiting_type`. Absent when the
   * type was given, so there is nothing to ask.
   */
  readonly typeConfidence?: { readonly value: number; readonly threshold: number };
  readonly observeWindowMs: number;
  readonly historySoftLimit: number;
}

export interface WorkItemStart extends ItemConfig {
  readonly kind: "start";
  readonly recovery?: {
    execution: string;
    status: Exclude<ItemState["tag"], "failed" | "cancelled" | "closed">;
    revision: number;
    effectSeq: number;
    joins?: number;
    manifestId?: Id;
    visit?: { stageId: string; traversalSeq: number; traversalId: Id; roundHistory?: RoundHistory };
    committedOutputs: readonly string[];
    /** Recoveries before this one since the item last stored an output. */
    earlier?: number;
    /** The approved plan of this visit was being published. */
    publishing?: boolean;
    /** The owner had chosen a direction from the brief of this visit. It is applied unless that brief already counts. */
    chosen?: boolean;
    commandKey?: string;
  };
  readonly intake: IntakeRecordRef;
  /** The items waiting on this one. */
  readonly waiters: readonly ItemId[];
}

/** The states of the ship_stage machine. */
export type ShipPhase =
  | "planning"
  | "assessing"
  | "joining"
  | "awaiting_approval"
  | "dispatching"
  | "awaiting_ci"
  | "reassessing"
  | "recording"
  | "verifying_main"
  | "waiting_repair"
  | "shipped"
  | "finding"
  | "escalated";

/** The approval the ship gate waits for or acts under. */
export interface Approval {
  readonly approvalId: Id;
  readonly scopeDigest: PipelineApprovalResolved["scopeDigest"];
  readonly state: "pending" | PipelineApprovalResolved["state"];
  readonly voidCause?: PipelineApprovalResolved["voidCause"];
  readonly sentBack?: PipelineApprovalResolved["sentBack"];
}

/** An approval that was asked for. A state carried on by an earlier version lacks the last two. */
export interface AskedApproval {
  readonly operationKey: Id;
  readonly approvalId: Id;
  /** The pass through the ship stage that asked. */
  readonly traversalId?: Id;
  /** What is known of its answer. It is kept here also when a revoked runtime ended the wait for it. */
  answer?: Approval;
  /** A join replaced the commit it was for, so the item may ask once more. */
  joined?: true;
  /** It was only for the push and the pull request, so the merge asks again. */
  published?: true;
}

export type MigrationTarget = Pick<MigrationRequest, "checkKey" | "target">;

export interface WorkItemState extends ItemConfig {
  intake: IntakeState;
  item: ItemState;
  /** The last revision a recorded transition returned. */
  revision: number | null;
  /** The contract calls, child starts and signals made so far; never reset. */
  effectSeq: number;
  itemManifestRef: Id | null;
  nextStageId: string;
  admission?: BoundIntakeSignal;
  roundHistory?: RoundHistory;
  roundStartedAt?: number;
  round?: {
    reason: EndReason;
    delayMs: number;
    headRevision?: string;
    noProgress?: true;
    settling?: true;
    refusedAt?: string;
    /** The reason of the refusal at `refusedAt`, once a failed preparation came after it. */
    refusal?: EndReason;
    /** How often in a row the preparation has failed for `reason`. */
    failures?: number;
  };
  roundRetry?: { at: string; reason: EndReason };
  roundFailure?: { step: string; failure: RoundFailure };
  settlingRoundReason?: EndReason;
  behind?: true;
  merge?: {
    operationId: Id;
    acceptance?: RecordAcceptedInput;
    acceptedRevisionRef?: Id;
    verificationStarted?: number;
    repairFailed?: boolean;
    delay?: number;
  };
  enteringRound?: boolean;
  /** A task was refused before its agent began. The next one is put together from the ticket as the tracker has it then. */
  refreshTicket?: true;
  /** The owner stopped the item before its start was over. It pauses under this command before its first stage. */
  pauseAtStart?: string;
  joinsBeforeRound?: number;
  traversalSeq: number;
  /** The last traversal that closed: a migration is checked at its boundary. Null before the first stage. */
  closedTraversalId: Id | null;
  planPublicationTraversalId?: Id;
  /** The brief visit of recovered research whose stored choice still has to be applied. */
  chosenBriefTraversalId?: Id;
  /** Where the rounds of recovered research begin once its brief counts. The brief stage takes no second one. */
  resumeAt?: string;
  edgeCounters: EdgeCounters;
  previousRuntime: string | null;
  stage: StageState | null;
  /** The evidence the stage's assessment waits for. */
  awaitedEvidence: Id | null;
  committedOutputs?: string[];
  /** The current traversal's tasks. Slots, leases and human-step waiters follow from their states. */
  tasks: Record<AssignmentId, TaskState>;
  /** The open run children, each owned by one assignment. */
  runs: Record<RunId, AssignmentId>;
  /** The run a revocation ended, which the assignment's next run succeeds. */
  revokedRuns: Record<AssignmentId, RunId>;
  /** The setup steps tasks still owe, whichever run asks: gone once a human ended the step or the desk refused it. */
  setups: Record<AssignmentId, { readonly stepId: Id | null }>;
  /** The waits already over for an assignment, closed or withdrawn: a late or repeated request starts none again. */
  endedSteps: (Pick<HumanStepRequestedSignal, "stepId" | "assignmentId"> & { readonly by: "closed" | "withdrawn" })[];
  approval: Approval | null;
  /** Where the ship stage is; null before the item's first one. */
  shipPhase: ShipPhase | null;
  /** How often the change was joined with a target branch that moved, over all passes through the ship stage. */
  joins: number;
  /** Automatic replacements started across all tasks and passes of this item. */
  replacements: number;
  /** Admitted parts across traversals, including skipped parts. */
  helpers?: number;
  /** A push may have left the factory, even if a probe later proved it absent. */
  pushTried: boolean;
  /** Storage has the proof of the last push that was tried, so a later pass can go on top of it. */
  pushProved?: boolean;
  /** This pass corrects a pushed change. It is joined with the target branch before it is planned. */
  joinFirst?: boolean;
  /** A review leaves the writer and the proof of the last push alone. */
  reviewingJoin?: boolean;
  /** The earlier review traversal, until the second look reaches shipping. */
  secondLookAt?: Id;
  /** While the merge waits for CI: when that wait ends for good. */
  ciWaitUntil: Instant | null;
  /** The effect operation of the current ship stage. */
  operation: OperationPlan | null;
  /** Every approval ever asked for. None is asked for or accepted a second time, whatever became of it. */
  usedApprovals: AskedApproval[];
  /** The migrations asked for since the last stage boundary; null is one without a target, which parks the item. */
  migrations: (MigrationTarget | null)[];
  lastMigration: MigrationDisposition | null;
  /** Every owner command by its key, reserved when it arrives; `answer` is null until it ran. */
  commands: Record<string, { readonly command: OwnerCommand; readonly answer: OwnerCommandDisposition | null }>;
  /** An owner stop reached the runs, so a resume must reach them too. */
  runsStopped: boolean;
  /** Runs stopped by name. A stop that crossed a failover holds the assignment until resume. */
  stoppedRuns: readonly RunId[];
  lastRefusal: HumanStepRefusal | null;
  /** Why the last stage escalated or the item stopped. */
  lastEscalation: EndReason | null;
  /** Why no run can finish the stage any more, once that is known; the item then ends with this reason. */
  unfinishable: EndReason | null;
  /** The check-ins runs reported as due. Nobody looked at any of them: each was released for the run to go on. */
  releasedCheckIns: (Pick<CheckInOccurrence, "runId" | "trigger"> & { readonly triggerId: Id })[];
  continuedRuns: number;
}

export type WorkItemInput = WorkItemStart | { readonly kind: "continue"; readonly state: WorkItemState };

export interface WorkflowCursor {
  readonly effectSeq: number;
  readonly awaitingEvidenceIds: readonly Id[];
}

export type WorkItemSnapshot = Readonly<WorkItemState> & { readonly heldTurnSlots: number };

export type WorkItemResult = Pick<
  WorkItemState,
  "intake" | "item" | "effectSeq" | "edgeCounters" | "continuedRuns" | "lastEscalation"
>;
