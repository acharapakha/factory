// Every choice WorkItemWorkflow makes that no domain machine makes. Pure.

import type {
  AdmissionAssessment,
  ApprovalScope,
  Digest,
  EffectProposal,
  GateVerdict,
  Id,
  LeaseReleaseActivityInput,
  MainVerification,
  MigrationRequiredSignal,
  OwnerCommand,
  PipelineApprovalResolved,
  ProblemCode,
  PublicationPlan,
  ReceiptState,
  RepairStart,
  RepairVerification,
  ReviewReturn,
  RunOutcome,
  ShipPlan,
  StageEvidence,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, Instant, ItemId, ProjectId, RunId } from "@acharapakha/factory-contracts/kernel";
import { planOperation, type StepEvent } from "@acharapakha/factory-domain/effects";
import {
  type EdgeCounters,
  type FindingDisposition,
  type IntakeEvaluation,
  type ItemState,
  resolveRoutingOutcome,
  route,
  type StageState,
  type TaskEvent,
  type TaskState,
  type ValidWorkType,
} from "@acharapakha/factory-domain/work";
import type { EndReason } from "./reasons.ts";
import type { Approval, MigrationTarget, ShipPhase, StagePlan, TaskPlan, WorkItemState } from "./types.ts";

// Before the item starts

/** Why this workflow cannot carry the item to its end, or null. Checked first, so no run is spent on it. */
export function planProblem(def: ValidWorkType, plans: Readonly<Record<string, StagePlan>>): string | null {
  const { stages, requiredOutputs, humanCheckpoints, completionPredicates } = def.definition;
  const research = def.definition.typeId === "research";
  const bug = def.definition.typeId === "bug";
  if (bug) {
    const { initialStage, edges, permittedEffectClasses } = def.definition;
    const goesTo = (from: string, next: string) =>
      edges.some(
        (e) => e.from === from && e.onOutcome === "passed" && e.to.variant === "stage" && e.to.stageId === next,
      );
    if (
      initialStage !== "triage" ||
      stages.length !== 3 ||
      edges.length !== 3 ||
      !goesTo("triage", "reproduce") ||
      !goesTo("reproduce", "implement") ||
      !edges.some((e) => e.from === "implement" && e.onOutcome === "passed" && e.to.variant === "terminate") ||
      permittedEffectClasses.length ||
      humanCheckpoints.length ||
      requiredOutputs.length !== 2 ||
      !requiredOutputs.some((o) => o.stageId === "triage" && o.outputId === "triage") ||
      !requiredOutputs.some((o) => o.stageId === "reproduce" && o.outputId === "test")
    )
      return "unsupported bug route";
  } else if (research) {
    if (
      def.definition.permittedEffectClasses.length ||
      (stages.length !== 2 && !(stages.length === 3 && stages.some(({ stageId }) => stageId === "review"))) ||
      !["brief", "investigate"].every((id) => stages.some(({ stageId }) => stageId === id)) ||
      requiredOutputs.length !== 2 ||
      !requiredOutputs.some((o) => o.stageId === "brief" && o.outputId === "brief") ||
      !requiredOutputs.some((o) => o.stageId === "investigate" && o.outputId === "report") ||
      humanCheckpoints.length !== 1 ||
      humanCheckpoints[0]?.stageId !== "brief" ||
      humanCheckpoints[0].checkpointId !== "direction"
    )
      return "unsupported research requirements";
  } else if (requiredOutputs.length + humanCheckpoints.length + completionPredicates.length > 0) {
    return "the work type requires outputs or checkpoints, which this workflow does not record";
  }
  for (const { stageId } of stages) {
    const plan = Object.hasOwn(plans, stageId) ? plans[stageId] : undefined;
    if (plan === undefined) return `stage ${stageId} has no plan`;
    const planReview = research && stageId === "review";
    if (
      planReview &&
      (plan.gates.length || plan.tasks.length > 1 || plan.tasks.some(({ roleMode }) => roleMode !== "default"))
    )
      return "plan review requires a single read-only validator";
    if (
      ((research && !planReview) || (bug && stageId !== "implement")) &&
      (plan.gates.length || plan.tasks.length !== 1 || plan.tasks[0]?.roleMode !== "code")
    )
      return "research requires a single read-only code researcher";
    if (bug && (plan.gates.length || plan.tasks.length !== 1)) return "bug stages require one task and no gates";
    const unsupported = plan.gates.filter((gate) => gate !== "ship_gate");
    if (unsupported.length > 0)
      return `stage ${stageId} needs gates this workflow does not carry: ${unsupported.join(", ")}`;
    if (!planReview && !ships(plan) && plan.tasks.length === 0) return `stage ${stageId} has nothing to do`;
    // Such a stage is given up after a failure or when its time is over, which must leave nobody at a step for it.
    const failsOver = failureLeadsOn(def.definition, stageId);
    if (failsOver === stageId) return `stage ${stageId} would be repeated after its own failure`;
    if ((failsOver || plan.timeLimitMs !== undefined) && plan.tasks.some((task) => task.humanSetup !== undefined))
      return `stage ${stageId} can be given up, so none of its tasks may need a person's setup`;
    const problem = taskGraphProblem(plan.tasks);
    if (problem !== null) return `stage ${stageId}: ${problem}`;
  }
  return null;
}

/** The stage that follows when this one fails, if the work type goes on then. */
export function failureLeadsOn(
  { edges }: Pick<ValidWorkType["definition"], "edges">,
  stageId: string,
): string | undefined {
  const edge = edges.find(
    ({ from, onOutcome, to }) => from === stageId && onOutcome === "escalated" && to.variant === "stage",
  );
  return edge?.to.variant === "stage" ? edge.to.stageId : undefined;
}

export const ships = ({ gates }: StagePlan): boolean => gates.includes("ship_gate");

function taskGraphProblem(tasks: readonly TaskPlan[]): string | null {
  const placed = new Set<AssignmentId>();
  let rest = tasks;
  while (rest.length > 0) {
    const ready = rest.filter((task) => (task.dependsOn ?? []).every((id) => placed.has(id)));
    if (ready.length === 0) return "a task depends on an unknown task or on itself";
    for (const { taskId } of ready) {
      if (placed.has(taskId)) return `task ${taskId} is planned twice`;
      placed.add(taskId);
    }
    rest = rest.filter((task) => !ready.includes(task));
  }
  return null;
}

/** An assessment as the intake machine's evaluation. A refusal for depth holds whatever depth the caller gave. */
export function intakeEvaluation(
  assessment: AdmissionAssessment,
  lineageDepth: number,
  maxLineageDepth: number,
): IntakeEvaluation {
  return {
    type: "intake_evaluated",
    sourceInTrigger: assessment.variant !== "dismissed",
    publicationBarrierOpen: assessment.variant === "held",
    openBlockers: 0,
    projectSuspended: false,
    lineageDepth: assessment.variant === "refused_depth" ? Math.max(lineageDepth, maxLineageDepth + 1) : lineageDepth,
    maxLineageDepth,
  };
}

// Owner commands

export interface CommandRefusal {
  readonly code: ProblemCode;
  readonly message: string;
}

const ENDED: readonly ItemState["tag"][] = ["delivered", "failed", "closed", "cancelled"];
export const hasEnded = (item: ItemState): boolean => ENDED.includes(item.tag);
/** Nothing new starts for the item: it ended, or it was cancelled and what it had started is still being ended. */
export const isOver = (item: ItemState): boolean => item.tag === "stopping" || hasEnded(item);
const STARTING: readonly ItemState["tag"][] = ["received", "triaging", "awaiting_type", "ready"];
/** The item has not reached its first stage, so it has no run and nothing to pause yet. */
export const isStarting = (item: ItemState): boolean => STARTING.includes(item.tag);

/** Why the item refuses a command now, or null. A command this workflow cannot carry out is refused, never faked. */
export function commandRefusal(
  command: OwnerCommand,
  now: {
    readonly projectId: ProjectId;
    readonly itemId: ItemId;
    readonly item: ItemState;
    readonly revision: number | null;
    readonly runs: Readonly<Record<RunId, AssignmentId>>;
    readonly tasks?: Readonly<Record<AssignmentId, TaskState>>;
    readonly runsStopped: boolean;
    readonly stoppedRuns: readonly RunId[];
    readonly roundRetry?: WorkItemState["roundRetry"];
    readonly pauseAtStart?: string;
  },
): CommandRefusal | null {
  const refuse = (message: string, code: ProblemCode = "invalid_request"): CommandRefusal => ({ code, message });
  if (command.projectId !== now.projectId) return refuse("the command names another project");
  if (command.itemId !== now.itemId) return refuse(`the command names item ${command.itemId}, not ${now.itemId}`);
  if (command.expectedRevision !== undefined && command.expectedRevision !== String(now.revision ?? 0)) {
    return refuse(`the item is at revision ${now.revision ?? 0}, not ${command.expectedRevision}`, "stale_revision");
  }
  const { tag } = now.item;
  const notNow = refuse(`item is ${tag}; cannot ${command.variant}`);
  if ("runId" in command && command.runId !== undefined) {
    // A stop or cancel can cross the end of the run. Until the replacement starts, its predecessor names the wait.
    const waiting = Object.values(now.tasks ?? {}).some((t) => t.tag === "waiting_quota" && t.runId === command.runId);
    if (!waiting && !Object.hasOwn(now.runs, command.runId)) return refuse(`the item has no open run ${command.runId}`);
    // The run would leave the command out without a word.
    const goesOn = !now.runsStopped && !now.stoppedRuns.includes(command.runId);
    if (command.variant !== "resume") return null;
    if (isOver(now.item)) return notNow;
    return goesOn ? refuse(`run ${command.runId} is not stopped`) : null;
  }
  switch (command.variant) {
    case "pause":
    case "stop":
      return tag === "running" || isStarting(now.item) ? null : notNow;
    case "resume":
      return tag === "paused" || (tag === "running" && now.roundRetry) || (isStarting(now.item) && now.pauseAtStart)
        ? null
        : notNow;
    case "cancel":
    case "request_migration":
      return isOver(now.item) ? notNow : null;
    case "approve":
      return refuse("an approval takes effect only when the human desk reports it with its scope digest");
    case "steer":
      return refuse("this workflow does not publish a steer yet");
    case "extend":
      return refuse("this workflow does not record an extension yet");
    case "confirm_type":
      return refuse("this workflow does not confirm a type yet");
    case "resolve_operation":
      return refuse("this workflow does not take a decision on an operation yet");
    default:
      return refuse("unknown owner command");
  }
}

/** What a migration signal asks to be checked; null when it names no plan or not what caused it. */
export function migrationTarget(signal: MigrationRequiredSignal): MigrationTarget | null {
  const { commandKey, triggerRef, targetManifestRef, planRef } = signal;
  if (targetManifestRef === undefined || planRef === undefined) return null;
  const target = { variant: "planned", targetManifestRef, planRef } as const;
  if (commandKey !== undefined) return { checkKey: { variant: "command", commandKey }, target };
  return triggerRef === undefined ? null : { checkKey: { variant: "trigger", triggerRef }, target };
}

/** A key names one command for good: reusing it for another is a conflict. All fields are plain values. */
export function sameCommand(a: OwnerCommand, b: OwnerCommand): boolean {
  const fields = (command: OwnerCommand) =>
    JSON.stringify(Object.entries(command).sort(([x], [y]) => (x < y ? -1 : 1)));
  return fields(a) === fields(b);
}

// Tasks and their runs

/** What the stage does next with its tasks. One failure ends the stage, whatever the others are doing. */
export function taskMove(
  plans: readonly TaskPlan[],
  tasks: Readonly<Record<AssignmentId, TaskState>>,
  stopped: readonly RunId[],
): "failed" | "done" | "start" | "wait" {
  if (plans.some(({ taskId }) => tasks[taskId]?.tag === "failed")) return "failed";
  if (plans.every(({ taskId }) => tasks[taskId]?.tag === "done")) return "done";
  return startable(plans, tasks, stopped).length > 0 ? "start" : "wait";
}

/** The tasks to move now: pending ones whose dependencies are done, ready ones and failovers the owner allows. */
export function startable(
  plans: readonly TaskPlan[],
  tasks: Readonly<Record<AssignmentId, TaskState>>,
  stopped: readonly RunId[],
): TaskPlan[] {
  return plans.filter(({ taskId, dependsOn = [] }) => {
    const task = tasks[taskId];
    if (task?.tag === "waiting_quota") return !stopped.includes(task.runId);
    const tag = task?.tag;
    return tag === "ready" || (tag === "pending" && dependsOn.every((id) => tasks[id]?.tag === "done"));
  });
}

/** What a run's end means for its running task. Only a result completes it; null is a child that failed to answer. */
export function runEnded(outcome: RunOutcome | null): TaskEvent {
  return outcome?.variant === "completed"
    ? { type: "result_accepted", resultRef: outcome.resultRef }
    : { type: "failed_after_retries" };
}

/**
 * The one lease release a task's change of state owes, or null. A run holds leases exactly while its task is
 * `running`, and a verification hold exactly while the task waits under it, so each is released once.
 */
export function leaseRelease(
  before: TaskState,
  after: TaskState,
  holdMaxMs: number | undefined,
): LeaseReleaseActivityInput | null {
  const { assignmentId } = before;
  const holds = before.tag === "waiting_human_step" && before.verificationHold;
  if (after.tag === "cancelled") {
    if (before.tag !== "running" && !holds) return null;
    const verification = holds ? { verificationRef: before.stepId } : {};
    return { reason: "task_cancelled", assignmentId, runId: before.runId, ...verification, stageDeclaresHold: false };
  }
  if (holds) return { reason: "verification_done", verificationRef: before.stepId, stageDeclaresHold: false };
  if (before.tag !== "running" || after.tag === "running") return null;
  const { runId } = before;
  if (after.tag === "done" || after.tag === "failed") return { reason: "run_ended", runId, stageDeclaresHold: false };
  const wait = { reason: "run_enters_wait", assignmentId, runId } as const;
  return after.tag === "waiting_human_step" && after.verificationHold
    ? {
        ...wait,
        verificationRef: after.stepId,
        stageDeclaresHold: true,
        ...(holdMaxMs === undefined ? {} : { holdMaxMs }),
      }
    : { ...wait, stageDeclaresHold: false };
}

// The ship gate

/** How a stage leaves its gates. An escalation has a finding of no kind, which routing always escalates. */
export type GateExit =
  | { readonly result: "clean"; readonly evidence?: StageEvidence; readonly planApproved?: true }
  | {
      readonly result: "shipped";
      readonly revisionRef: Id;
      readonly evidence?: StageEvidence;
      /** What is wrong on the target branch, although this change isn't shown to have caused it. */
      readonly note?: EndReason | undefined;
    }
  | {
      readonly result: "finding";
      readonly findingId: Id;
      readonly kind: FindingDisposition;
      readonly reason?: EndReason;
    }
  | { readonly result: "escalated"; readonly findingId: Id; readonly reason: EndReason; readonly afterMerge?: true };

/** How long a merge waits for CI under one approval, and how often it is asked for meanwhile. */
export const CI_WAIT = { pollMs: 60_000, maxMs: 2 * 60 * 60_000 } as const;

export function mainDecision(answer: MainVerification | null, elapsedMs: number, repairFailed = false) {
  if (answer?.variant === "passed" || (answer?.variant === "none" && elapsedMs >= 600_000))
    return { next: "verified", note: undefined } as const;
  if (answer?.variant !== "failed")
    return elapsedMs >= CI_WAIT.maxMs
      ? ({ next: "retry", reason: "main_unverified" } as const)
      : ({ next: "wait", ms: Math.min(CI_WAIT.pollMs, CI_WAIT.maxMs - elapsedMs), failedOnce: undefined } as const);
  if (answer.cause === "caused_here" && !repairFailed) return { next: "repair", check: answer.check } as const;
  const prefix = answer.cause === "broken_before" ? "main_red_before:" : "main_red:";
  const label = answer.cause === "maybe_chance" ? "main_red_once:" : prefix;
  return { next: "retry", reason: `${label}${answer.check.slice(0, 128 - label.length)}` } as const;
}

function mainRed(prefix: "main_red:" | "main_red_before:" | "main_red_once:", check: string) {
  return { next: "verified", note: `${prefix}${check.slice(0, 128 - prefix.length)}` } as const;
}

export function legacyMainDecision(answer: MainVerification | null, elapsedMs: number, failedOnce?: string) {
  if (answer?.variant === "passed") return { next: "verified", note: undefined } as const;
  if (answer?.variant === "failed") {
    if (answer.cause === "caused_here") return { next: "repair", check: answer.check } as const;
    if (answer.cause === "broken_before") return mainRed("main_red_before:", answer.check);
    if (answer.cause === "maybe_chance") failedOnce = answer.check;
    else if (answer.cause !== "unknown" || failedOnce === undefined || elapsedMs >= CI_WAIT.maxMs)
      return mainRed("main_red:", answer.check);
  }
  // An inconclusive poll cannot erase a known failure.
  if (failedOnce !== undefined) {
    const remaining = CI_WAIT.maxMs - elapsedMs;
    if (remaining <= 0) return mainRed("main_red_once:", failedOnce);
    return { next: "wait", ms: Math.min(5 * 60_000, remaining), failedOnce } as const;
  }
  if (answer?.variant === "none" && elapsedMs >= 10 * 60_000) return { next: "verified", note: undefined } as const;
  if (elapsedMs >= CI_WAIT.maxMs) return { next: "verified", note: "main_unverified" } as const;
  return { next: "wait", ms: Math.min(CI_WAIT.pollMs, CI_WAIT.maxMs - elapsedMs) } as const;
}

export function repairStartDecision(answer: RepairStart | null, elapsedMs: number) {
  if (answer?.variant === "started") return { next: "poll", repairItemId: answer.repairItemId } as const;
  if (answer?.reason === "ineligible") return { next: "red", exhausted: true } as const;
  if (elapsedMs >= CI_WAIT.maxMs) return { next: "red" } as const;
  if (answer?.reason === "evidence_changed") return { next: "recheck" } as const;
  // Intake can recover a stored repair even if the first answer was lost.
  return { next: "retry", ms: Math.min(CI_WAIT.pollMs, CI_WAIT.maxMs - elapsedMs) } as const;
}

const HOUR = 60 * 60_000;
export const REPAIR_LIMIT = 7 * 24 * HOUR;

export function repairDecision(answer: RepairVerification | null, elapsedMs: number) {
  if (elapsedMs >= REPAIR_LIMIT || answer?.variant === "failed") return { next: "red" } as const;
  if (answer?.variant === "repaired") return { next: "verified" } as const;
  const interval = elapsedMs < HOUR ? 60_000 : elapsedMs < 24 * HOUR ? 15 * 60_000 : HOUR;
  return { next: "wait", ms: Math.min(interval, REPAIR_LIMIT - elapsedMs) } as const;
}

/** Where an event with a condition leads. The conditions are `may_ask_again` and `may_join`. */
type ShipStep = ShipPhase | { readonly allowed: ShipPhase; readonly otherwise: ShipPhase };
/**
 * The transitions of machines/ship_stage.machine.json. A workflow may not import the table generated from it, so a
 * test compares the two for every state and event.
 */
const SHIP_STEPS = {
  planning: {
    ship_planned: "assessing",
    nothing_to_ship: "finding",
    plan_refused: "escalated",
    rejected: "finding",
    sent_back: "finding",
    runtime_revoked: "planning",
    target_moved: { allowed: "joining", otherwise: "finding" },
  },
  assessing: {
    owner_required: "awaiting_approval",
    review_after_join: "finding",
    second_look: "finding",
    gate_failed: "finding",
    gate_unusable: "escalated",
    rejected: "finding",
    sent_back: "finding",
    runtime_revoked: "planning",
    target_moved: { allowed: "joining", otherwise: "finding" },
  },
  joining: {
    base_joined: "planning",
    join_refused: "finding",
    join_failed: "escalated",
    rejected: "finding",
    sent_back: "finding",
    runtime_revoked: "planning",
  },
  awaiting_approval: {
    target_moved: { allowed: "joining", otherwise: "finding" },
    approved: "dispatching",
    rejected: "finding",
    sent_back: "finding",
    approval_unusable: "escalated",
    runtime_revoked: "planning",
    approval_lost: { allowed: "planning", otherwise: "escalated" },
  },
  dispatching: {
    ci_pending: "awaiting_ci",
    merge_denied: "reassessing",
    approval_lost: { allowed: "planning", otherwise: "escalated" },
    target_moved: { allowed: "joining", otherwise: "finding" },
    operation_stopped: "escalated",
    runtime_revoked: "planning",
    all_steps_verified: "recording",
    published: "planning",
    wait_exhausted: "escalated",
  },
  awaiting_ci: { wait_ended: "dispatching", runtime_revoked: "planning" },
  reassessing: {
    sent_back: "finding",
    ci_failed: "finding",
    target_moved: "finding",
    denial_stands: "escalated",
    runtime_revoked: "planning",
  },
  recording: {
    acceptance_stored_unverified: "verifying_main",
    acceptance_missing: "escalated",
  },
  waiting_repair: { main_verified: "shipped", main_failed: "escalated" },
  verifying_main: {
    repair_started: "waiting_repair",
    main_verified: "shipped",
    main_failed: "escalated",
  },
} as const satisfies Partial<Record<ShipPhase, Readonly<Record<string, ShipStep>>>>;

type KeysOf<T> = T extends unknown ? keyof T : never;
export type ShipEvent = KeysOf<(typeof SHIP_STEPS)[keyof typeof SHIP_STEPS]>;

/** The ship stage's next phase, or null when this phase does not accept the event. */
export function shipTransition(phase: ShipPhase, event: ShipEvent, allowed: boolean): ShipPhase | null {
  const steps: Partial<Record<ShipPhase, Partial<Record<ShipEvent, ShipStep>>>> = SHIP_STEPS;
  const step = steps[phase]?.[event];
  if (step === undefined || typeof step === "string") return step ?? null;
  return allowed ? step.allowed : step.otherwise;
}

/** Why a planned ship operation cannot be carried out, or null. Checked before the owner is asked for anything. */
export function shipPlanProblem(
  def: ValidWorkType,
  { proposal, mergeStepId }: PublicationPlan & Partial<Pick<ShipPlan, "mergeStepId">>,
): EndReason | null {
  const planned = planOperation(effectIntent(proposal), null);
  if (!planned.ok) return `ship_plan_${planned.error.problem}`;
  const classes = [proposal.effectClass, ...proposal.steps.map(({ destination }) => destination.effectClass)];
  if (!classes.every((effectClass) => def.definition.permittedEffectClasses.includes(effectClass))) {
    return "ship_plan_effect_not_permitted";
  }
  return !mergeStepId || proposal.steps.some(({ stepId }) => stepId === mergeStepId)
    ? null
    : "ship_plan_without_merge_step";
}

export const effectIntent = ({ steps, ...operation }: EffectProposal) => ({
  operationKey: operation.operationKey,
  effectClass: operation.effectClass,
  inputDigest: operation.inputDigest,
  onPartial: operation.onPartial,
  steps: steps.map(({ stepId, dependsOn }) => ({ stepKey: stepId, dependsOn })),
});

const FAILED_GATE: Readonly<
  Record<Extract<GateVerdict, { variant: "failed" }>["reasonCode"], FindingDisposition | null>
> = {
  ci_failed: "ship_condition_unmet",
  head_moved: "local_fix",
  validation_failed: "local_fix",
  contract_unamended: "local_fix",
  out_of_scope: "local_fix",
  inputs_unbound: null,
  unsupported_gate_kind: null,
  merge_forbidden: null,
};

/** The owner's approval is the only authority to ship: a verdict leads to asking for it, or out of the stage. */
export function gateDecision(
  verdict: GateVerdict,
  operation: EffectProposal,
): { readonly next: "ask"; readonly scope: ApprovalScope } | { readonly next: "leave"; readonly exit: GateExit } {
  const escalate = (reason: EndReason) =>
    ({ next: "leave", exit: { result: "escalated", findingId: verdict.assessmentRef, reason } }) as const;
  switch (verdict.variant) {
    case "failed": {
      const kind = FAILED_GATE[verdict.reasonCode];
      if (kind === null) return escalate(verdict.reasonCode);
      return {
        next: "leave",
        exit: { result: "finding", findingId: verdict.assessmentRef, kind, reason: verdict.reasonCode },
      };
    }
    case "passed":
      return escalate("no_approval");
    case "owner_required": {
      const covered = operation.steps.every(({ stepId }) => stepScopeDigest(verdict.approvalScope, operation, stepId));
      return covered ? { next: "ask", scope: verdict.approvalScope } : escalate("approval_scope_incomplete");
    }
  }
}

/** No call without a route back. Only a stored finding replaces the question to the owner. */
export function reviewReturn(def: ValidWorkType, stageId: string, counters: EdgeCounters) {
  const back = route({ def, stageId, outcome: "sent_back", counters, extensions: [] });
  if (
    !back.ok ||
    back.value.decision !== "take" ||
    back.value.chosenBy === "on_cap" ||
    back.value.edge.to.variant !== "stage"
  )
    return null;
  return (answer: ReviewReturn | null): GateExit | null =>
    answer?.variant === "returned" ? { result: "finding", findingId: answer.ref, kind: "sent_back" } : null;
}

/** The digest of the approved scope of one step, which its dispatch consumes. */
export function stepScopeDigest(scope: ApprovalScope, operation: EffectProposal, stepId: Id): Digest | undefined {
  return scope.steps.find((s) => s.operationKey === operation.operationKey && s.stepId === stepId)?.stepScopeDigest;
}

/** A resolution counts only for the approval and digest waited for; once decided, only a void still changes it. */
export function resolveApproval(current: Approval | null, resolved: PipelineApprovalResolved): Approval | null {
  if (current?.approvalId !== resolved.approvalId || current.scopeDigest !== resolved.scopeDigest) return current;
  const open = current.state === "pending" || (current.state === "approved" && resolved.state === "voided");
  return open ? resolved : current;
}

/** Takes an answer to whichever approval it is of, also when nobody waits for that one any more. */
export function noteAnswer(
  state: Pick<WorkItemState, "approval" | "usedApprovals">,
  resolved: PipelineApprovalResolved,
) {
  state.approval = resolveApproval(state.approval, resolved);
  const asked = state.usedApprovals.find(({ approvalId }) => approvalId === resolved.approvalId);
  if (asked?.answer) asked.answer = resolveApproval(asked.answer, resolved) ?? asked.answer;
}

/** How the stage ends when the owner said no: with the end of the work, or with another attempt at it. */
export function saidNo({ approvalId, sentBack }: Approval): readonly [ShipEvent, GateExit] {
  const kind = sentBack === true ? "sent_back" : "rejected";
  return [kind, { result: "finding", findingId: approvalId, kind }];
}

/**
 * What a dispatch's reported receipt means for the step; empty for an answer that does not say the step was sent or
 * refused. A receipt never proves the effect, so even `verified` leads to a probe.
 */
export function dispatchEvents(receipt: ReceiptState, at: Instant): readonly StepEvent[] {
  const sent: readonly StepEvent[] = [{ type: "final_check_allowed" }, { type: "dispatch_started", at }];
  switch (receipt) {
    case "denied":
      return [{ type: "final_check_denied" }];
    case "observed":
    case "verified":
      return [...sent, { type: "call_succeeded" }];
    case "dispatching":
    case "uncertain":
    case "reconciling":
      return [...sent, { type: "call_ambiguous" }, { type: "reconcile_started" }];
    default:
      return [];
  }
}

/** The step of a dispatch that was never answered: it may have been sent, and nothing says so. */
export const unanswered = (at: Instant): readonly StepEvent[] => [
  { type: "final_check_allowed" },
  { type: "dispatch_started", at },
  { type: "call_ambiguous" },
];

// Routing

export function returnsToWriter(
  edge: ValidWorkType["definition"]["edges"][number],
  plans: WorkItemState["stagePlans"],
) {
  if (edge.to.variant !== "stage" || (edge.onOutcome !== "sent_back" && edge.onOutcome !== "local_fix")) return false;
  const plan = plans[edge.to.stageId];
  return plan !== undefined && !ships(plan);
}

export type NextStage =
  | {
      readonly to: "stage";
      readonly stageId: string;
      readonly counters: EdgeCounters;
      readonly returnReason?: EndReason;
    }
  | {
      readonly to: "delivered";
      readonly evidence: StageEvidence;
      readonly note?: EndReason | undefined;
      readonly counters: EdgeCounters;
    }
  | { readonly to: "plan_publication"; readonly counters: EdgeCounters }
  | {
      readonly to: "stopped";
      readonly replayFailure?: boolean;
      readonly afterMerge?: true;
      readonly reason: EndReason;
      readonly counters: EdgeCounters;
    };

/** Where an exited stage leads. A route this workflow cannot take stops the item with its reason. */
export function nextStage(
  def: ValidWorkType,
  exited: Extract<StageState, { tag: "exited" }>,
  exit: GateExit,
  counters: EdgeCounters,
  plans: WorkItemState["stagePlans"],
): NextStage {
  // No recovery edge can send an already merged change back through dispatch.
  if (exit.result === "escalated" && exit.afterMerge)
    return { to: "stopped", reason: exit.reason, counters, afterMerge: true };
  const resolved = resolveRoutingOutcome(exited, {
    findings: exit.result === "finding" ? [{ findingId: exit.findingId, kind: exit.kind }] : [],
    ...(exit.result === "shipped" ? { shipOperation: "complete" } : {}),
  });
  const { outcome } = resolved;
  // What was found says more than the name of the outcome or of the end it leads to.
  const reason = ("reason" in exit ? exit.reason : undefined) ?? resolved.reason;
  const stop = (why: EndReason) => ({ to: "stopped", reason: why, counters }) as const;
  const routed = route({ def, stageId: exited.traversal.stageId, outcome, counters, extensions: [] });
  if (!routed.ok || routed.value.decision === "choose") return stop("route_needs_a_choice");
  if (routed.value.decision === "escalate")
    return stop(routed.value.reason === "no_route" ? reason : routed.value.reason);
  const { edge, counters: counted } = routed.value;
  switch (edge.to.variant) {
    case "stage":
      if (
        def.definition.typeId === "research" &&
        edge.to.stageId === "review" &&
        plans.review?.tasks.length === 0 &&
        "evidence" in exit &&
        exit.evidence
      )
        return { to: "delivered", evidence: exit.evidence, note: undefined, counters: counted };
      return {
        to: "stage",
        stageId: edge.to.stageId,
        counters: counted,
        ...(returnsToWriter(edge, plans) && { returnReason: reason }),
      };
    case "terminate": {
      const { outcomeId } = edge.to;
      const successful = def.definition.terminationOutcomes.some((o) => o.outcomeId === outcomeId && o.successful);
      if (!successful) return { to: "stopped", reason, counters: counted };
      // Delivery needs assessed evidence. For an optional plan review, that evidence is the report.
      const optionalPlanReview =
        def.definition.typeId === "research" && exited.traversal.stageId === "review" && outcome === "escalated";
      return (outcome === "passed" || optionalPlanReview) && "evidence" in exit && exit.evidence !== undefined
        ? { to: "delivered", evidence: exit.evidence, note: "note" in exit ? exit.note : undefined, counters: counted }
        : stop("successful_end_without_a_pass");
    }
    default:
      return stop(`route_to_${edge.to.variant}_unsupported`);
  }
}

export function nextRound(previous: WorkItemState["round"], reason: EndReason, finishedRevision?: string) {
  const headRevision = finishedRevision ?? previous?.headRevision;
  const progressed = finishedRevision !== undefined && finishedRevision !== previous?.headRevision;
  const delayMs = !progressed && previous?.noProgress ? retryDelay(previous.delayMs) : 0;
  return { reason, delayMs, ...(headRevision && { headRevision }), ...(!progressed && { noProgress: true as const }) };
}

export const retryDelay = (previous: number) => Math.min(600_000, Math.max(60_000, previous * 2));

export function legacyNextRound(previous: WorkItemState["round"], reason: EndReason, headRevision?: string) {
  const repeated = previous && previous.headRevision === headRevision;
  const delayMs = repeated ? Math.min(3_600_000, Math.max(60_000, previous.delayMs * 2)) : 0;
  return { reason, delayMs, ...(headRevision && { headRevision }) };
}
