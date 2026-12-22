// What WorkItemWorkflow takes, keeps and shows. Its whole state is one plain JSON object, so
// continue-as-new carries all of it and a new field cannot be forgotten.

import type {
  EffectProposal,
  HumanStepRefusal,
  HumanStepRequest,
  HumanStepRequestedSignal,
  Id,
  MigrationDisposition,
  MigrationRequest,
  OwnerCommand,
  OwnerCommandDisposition,
  PipelineApprovalResolved,
  RunStart,
  StageBinding,
  WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, ItemId, ProjectId, RunId } from "@acharapakha/factory-contracts/kernel";
import type { OperationPlan } from "@acharapakha/factory-domain/effects";
import type {
  EdgeCounters,
  IntakeRecordRef,
  IntakeState,
  ItemState,
  StageState,
  TaskState,
} from "@acharapakha/factory-domain/work";

/** Query: the open recovery cursor. */
export const WORK_ITEM_CURSOR_QUERY = "pipeline.cursor.v1";
/** Query: the workflow's state, for status and tests. */
export const WORK_ITEM_STATE_QUERY = "pipeline.state.v1";

export interface TaskPlan {
  readonly taskId: AssignmentId;
  readonly provider: string;
  readonly profileId: Id;
  readonly roleMode: RunStart["roleMode"];
  readonly dependsOn?: readonly AssignmentId[];
  /** A setup step only a human can do, asked for when the task starts, until it is settled. */
  readonly humanSetup?: HumanStepRequest["origin"];
}

/** The ship stage's effect operation: its proposal without the identities the workflow adds. */
export interface ShipOperation extends Omit<EffectProposal, "commandId" | "scope"> {
  /** The step whose completion makes the merged revision. */
  readonly mergeStepId: Id;
}

export interface StagePlan {
  readonly gates: StageBinding["gates"];
  readonly tasks: readonly TaskPlan[];
  /** The stage plans its tasks before running them. */
  readonly fanOut?: boolean;
  /** Present exactly when `gates` holds `ship_gate`. */
  readonly ship?: ShipOperation;
}

interface ItemConfig {
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly correlationId: Id;
  readonly workDefinition: WorkDefinition;
  readonly stagePlans: Readonly<Record<string, StagePlan>>;
  readonly lineageDepth: number;
  readonly riskRef: Id;
  /** How sure triage is of the work type; below the threshold the item waits in `awaiting_type`. */
  readonly typeConfidence: { readonly value: number; readonly threshold: number };
  readonly observeWindowMs: number;
  readonly historySoftLimit: number;
}

export interface WorkItemStart extends ItemConfig {
  readonly kind: "start";
  readonly intake: IntakeRecordRef;
  /** The items waiting on this one. */
  readonly waiters: readonly ItemId[];
}

/** The approval the ship gate waits for or acts under. */
export interface Approval {
  readonly approvalId: Id;
  readonly scopeDigest: PipelineApprovalResolved["scopeDigest"];
  readonly state: "pending" | PipelineApprovalResolved["state"];
  readonly voidCause?: PipelineApprovalResolved["voidCause"];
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
  traversalSeq: number;
  /** The last traversal that closed: a migration is checked at its boundary. Null before the first stage. */
  closedTraversalId: Id | null;
  edgeCounters: EdgeCounters;
  previousRuntime: string | null;
  stage: StageState | null;
  /** The evidence the stage's assessment waits for. */
  awaitedEvidence: Id | null;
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
  /** The effect operation of the current ship stage. */
  operation: OperationPlan | null;
  /** Every approval ever asked for. None is asked for or accepted a second time, whatever became of it. */
  usedApprovals: { readonly operationKey: Id; readonly approvalId: Id }[];
  /** The migrations asked for since the last stage boundary; null is one without a target, which parks the item. */
  migrations: (MigrationTarget | null)[];
  lastMigration: MigrationDisposition | null;
  /** Every owner command by its key, reserved when it arrives; `answer` is null until it ran. */
  commands: Record<string, { readonly command: OwnerCommand; readonly answer: OwnerCommandDisposition | null }>;
  /** An owner stop reached the runs, so a resume must reach them too. */
  runsStopped: boolean;
  lastRefusal: HumanStepRefusal | null;
  /** Why the last stage escalated or the item stopped. */
  lastEscalation: string | null;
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
