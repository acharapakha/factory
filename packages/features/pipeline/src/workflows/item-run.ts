// One item's state and the only code that changes it. Handlers put jobs in the inbox and the workflow runs
// them one at a time at its waits, so nothing races: a command runs once and a child is released once.

import type {
  BoundIntakeSignal,
  CheckInGateSignal,
  CheckInOccurrence,
  DelegationProgress,
  HumanStepClosedSignal,
  HumanStepRefusal,
  HumanStepRequest,
  Id,
  OwnerCommand,
  OwnerCommandDisposition,
  ReleaseRevoked,
  ResolutionScope,
  RunCommandSignal,
  RunOutcome,
  RunStart,
  StageEvidence,
  TransitionRecordRequest,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import type { AssignmentId, CommandId, Result, RunId } from "@acharapakha/factory-contracts/kernel";
import {
  type IntakeEvent,
  type IntakeState,
  type InvalidTransition,
  type ItemEvent,
  type ItemState,
  intakeTransition,
  itemTransition,
  type StageEvent,
  type StageState,
  stageTransition,
  type TaskEvent,
  type TaskState,
  taskTransition,
  type ValidWorkType,
  validateWorkType,
  type WorkEffect,
} from "@acharapakha/factory-domain/work";
import { ApplicationFailure, condition, ParentClosePolicy, uuid4, WorkflowIdReusePolicy } from "@temporalio/workflow";
import { commandRefusal, failureLeadsOn, isOver, isStarting, leaseRelease, runEnded } from "./decisions.ts";
import { signalExternal, startChild } from "./generated/calls.ts";
import { declaredCalls } from "./io.ts";
import { countsAsTry, type EndReason } from "./reasons.ts";
import {
  itemEndEnabled,
  planReviewReturnsEnabled,
  preparationReasonEnabled,
  roundsEnabled,
  unlimitedReturnsEnabled,
} from "./round-patch.ts";
import type { WorkItemState } from "./types.ts";

/** Thrown at a wait once the item has ended or is being cancelled, to leave whatever was going on. */
export class ItemEnded extends Error {}

export class RoundEnded extends Error {
  readonly reason: EndReason;
  constructor(reason: EndReason) {
    super(reason);
    this.reason = reason;
  }
}

/** Thrown at a wait once the stage's runtime was revoked, so nothing done under it goes on. */
export class RuntimeRevoked extends Error {
  readonly trigger: ResolutionScope["trigger"];
  constructor(trigger: ResolutionScope["trigger"]) {
    super();
    this.trigger = trigger;
  }
}

/**
 * The order in which jobs that wait together run, whatever order they arrived in: what stops work, then what
 * people did, then what runs report. So no result counts that a revocation or a cancel should have ended.
 */
const RANKS = ["first", "step", "result"] as const;
type Rank = (typeof RANKS)[number];

type Part = NonNullable<DelegationProgress["part"]>;
type ActiveHelper = Pick<Part, "index" | "runId"> & { stop?: "time_up" | "cancelled" | "failed" };

const MAX_REPLACEMENTS = 10;

/** Why a run or an item is being stopped: the owner's command, or the workflow itself. */
type Cause = { readonly commandKey: string; readonly reason?: Id } | { readonly causeRef: Id };

export const newCommandId = (): CommandId => uuid4() as CommandId;

/** A machine refused an event this workflow only sends when it holds: a defect, so the workflow fails. */
function accepted<S>(
  result: Result<
    { state: S; effects: readonly WorkEffect[] },
    { rejected: InvalidTransition; event: { type: string } }
  >,
): { state: S; effects: readonly WorkEffect[] } {
  if (result.ok) return result.value;
  throw ApplicationFailure.nonRetryable(`${result.error.event.type} was refused`, "invalid_transition");
}

export class ItemRun {
  readonly state: WorkItemState;
  readonly call: ReturnType<typeof declaredCalls>;
  directionVisit: string | null = null;
  /** The last intake signal not yet assessed. */
  intakeSignal: BoundIntakeSignal | null = null;
  readonly #inbox: { readonly rank: Rank; readonly job: () => Promise<void> }[] = [];
  /** A revocation took the stage back to selecting its runtime, and the traversal has not yet noticed. */
  #revoked: ResolutionScope["trigger"] | null = null;
  /** A merge observed on the host needs acceptance and verification under the current traversal. */
  outsideMerged = false;
  /** A lost receipt may have committed the move. Adopt it only if storage confirms it. */
  pendingMove?: ItemState;
  #cancelCause?: Cause;
  merged?: { operationId: string; evidence?: StageEvidence };
  /** Once per traversal. While the gate records a return, keep the stage in gating as for a sent step. */
  reviewReturn: "available" | { revoked?: ReleaseRevoked } | null = null;
  /** A revocation that came while an effect was under way. */
  #deferred: ReleaseRevoked | null = null;
  /** Settles when the child of each run started here has closed. */
  readonly #closed: Promise<unknown>[] = [];
  /** Why the open stage is given up: its runs are ended, its steps withdrawn, and the stage that follows a failure begins. */
  givenUp: "stage_time_over" | "unfinishable" | null = null;
  /** How often the item was stopped or left a stop. Compared only within one run of the workflow. */
  pauses = 0;
  /** A command naming a predecessor can lift this pause, but never a separate pause of the item. */
  #pausedForReplacement = false;
  /** The setup requests the desk has not answered yet. */
  #setupRequests = 0;

  constructor(state: WorkItemState, commandKey?: string) {
    if (state.item.tag === "stopping")
      this.#cancelCause = commandKey ? { commandKey, reason: "owner_cancelled" } : { causeRef: state.itemId };
    this.state = state;
    this.call = declaredCalls(`wi/${state.itemId}`, () => {
      this.state.effectSeq += 1;
      return this.state.effectSeq;
    });
  }

  /** Old tickets keep their stored definition. Use the current correction routes when deciding where to go. */
  correctionRoutes(def: ValidWorkType): ValidWorkType {
    const { typeId, limits, edges } = this.state.workDefinition;
    if (typeId === "research" && this.state.stagePlans.review && planReviewReturnsEnabled()) {
      const updated = validateWorkType({
        ...this.state.workDefinition,
        limits: { maxTransitions: Number.MAX_SAFE_INTEGER },
        edges: [
          ...edges,
          {
            edgeId: "plan_correction",
            from: "review",
            onOutcome: "local_fix",
            to: { variant: "stage", stageId: "investigate" },
          },
        ],
      });
      if (!updated.ok)
        throw ApplicationFailure.nonRetryable("invalid plan correction route", "invalid_work_definition");
      return updated.value;
    }
    if (
      (typeId !== "ticket_with_review" && typeId !== "ticket_without_validation") ||
      !unlimitedReturnsEnabled() ||
      (limits.maxTransitions === Number.MAX_SAFE_INTEGER &&
        !edges.some(
          ({ onOutcome, cap }) => cap !== undefined && (onOutcome === "sent_back" || onOutcome === "second_look"),
        ))
    )
      return def;
    const updated = validateWorkType({
      ...this.state.workDefinition,
      limits: { maxTransitions: Number.MAX_SAFE_INTEGER },
      edges: edges.map((edge) => {
        if (edge.onOutcome !== "sent_back" && edge.onOutcome !== "second_look") return edge;
        const { cap: _cap, onCap: _onCap, ...route } = edge;
        return route;
      }),
    });
    if (!updated.ok) throw ApplicationFailure.nonRetryable("invalid correction routes", "invalid_work_definition");
    return updated.value;
  }

  takeIntakeSignal(): Id {
    const signal = this.intakeSignal;
    this.intakeSignal = null;
    if (signal) this.state.admission = signal;
    if (signal === null) throw ApplicationFailure.nonRetryable("no intake signal", "invalid_request");
    return signal.intakeId;
  }

  // Waiting

  post(rank: Rank, job: () => Promise<void>): void {
    this.#inbox.push({ rank, job });
  }

  #nextJob(): (() => Promise<void>) | undefined {
    for (const rank of RANKS) {
      const at = this.#inbox.findIndex((waiting) => waiting.rank === rank);
      if (at >= 0) return this.#inbox.splice(at, 1)[0]?.job;
    }
    return undefined;
  }

  /** Runs jobs until `done` holds with none left, or `ms` passed. */
  async settle(done: () => boolean, ms?: number): Promise<void> {
    const until = ms === undefined ? null : Date.now() + ms;
    for (;;) {
      const job = this.#nextJob();
      if (job !== undefined) {
        await job();
        continue;
      }
      if (done() || (until !== null && Date.now() >= until)) return;
      const wake = () => this.#inbox.length > 0 || done();
      await (until === null ? condition(wake) : condition(wake, until - Date.now()));
    }
  }

  /** `settle` for work in progress: throws `ItemEnded` or `RuntimeRevoked` once it must not go on. */
  async waitUntil(done: () => boolean, ms?: number): Promise<void> {
    await this.settle(() => isOver(this.state.item) || this.#revoked !== null || done(), ms);
    if (isOver(this.state.item)) throw new ItemEnded();
    const revoked = this.#revoked;
    if (revoked === null) return;
    this.#revoked = null;
    throw new RuntimeRevoked(revoked);
  }

  /** Awaits a call while jobs still run, so an outage behind it cannot hold up an owner's cancel. */
  async during<T>(call: Promise<T>): Promise<T> {
    let settled = false;
    const mark = () => {
      settled = true;
    };
    call.then(mark, mark);
    await this.waitUntil(() => settled);
    return call;
  }

  /**
   * `during` for work whose result is stored and changes what comes next. A revocation takes hold only at the next
   * wait, so that nothing starts again beside work that is still going on.
   */
  async outlast<T>(call: Promise<T>): Promise<T> {
    let settled = false;
    const mark = () => {
      settled = true;
    };
    call.then(mark, mark);
    await this.settle(() => settled || isOver(this.state.item));
    if (isOver(this.state.item)) throw new ItemEnded();
    return call;
  }

  /** `during` for what must be known before the item closes: a cancel is carried out meanwhile and does not leave. */
  async finish<T>(call: Promise<T>): Promise<T> {
    let settled = false;
    const mark = () => {
      settled = true;
    };
    call.then(mark, mark);
    await this.settle(() => settled);
    return call;
  }

  /** Passes when the item runs; called before anything new starts, so a pause or cancel takes hold there. */
  running(): Promise<void> {
    return this.waitUntil(() => this.state.item.tag === "running");
  }

  /**
   * Waits while the owner has the item stopped, and tells whether it was stopped or resumed after `since`. A parked item
   * needs no resume.
   */
  async resumed(since = this.pauses): Promise<boolean> {
    if (this.state.item.tag === "paused") await this.waitUntil(() => this.state.item.tag !== "paused");
    return this.pauses !== since;
  }

  /** `running` for what follows a merge: a cancel can't take that back, so it is carried on to its end. */
  runningAfterMerge(): Promise<void> {
    return this.settle(() => this.state.item.tag === "running" || isOver(this.state.item));
  }

  // Machines

  /** The item moves only once the move is stored, so a refused record leaves it where storage has it. */
  async item(
    event: ItemEvent,
    cause?: Cause | { operationId: string },
    stageEvidence?: StageEvidence,
    note?: EndReason,
  ): Promise<void> {
    const { state } = this;
    const { itemId } = state;
    const { state: next, effects } =
      event.type === "pipeline_stopped" && !itemEndEnabled()
        ? { state: { tag: "failed", itemId, reasonRef: event.reasonRef } as const, effects: [] }
        : event.type === "pipeline_completed" && !event.delivery && !itemEndEnabled()
          ? { state: { tag: "delivered", itemId } as const, effects: [] }
          : accepted<ItemState>(itemTransition(state.item, event));
    const reasonRef =
      event.type === "pipeline_stopped"
        ? event.reasonRef
        : event.type === "cancel_finished" && cause && "commandKey" in cause
          ? cause.reason
          : note;
    if (event.type === "human_cancel" && cause && !("operationId" in cause)) this.#cancelCause = cause;
    await this.#record(next, {
      // The stored command holds its own causation.
      ...(cause && "commandKey" in cause
        ? { commandKey: cause.commandKey }
        : cause && "operationId" in cause
          ? {
              causation: {
                variant: "operation",
                operationId: cause.operationId,
                correlationId: state.correlationId,
              } as const,
            }
          : cause && "causeRef" in cause
            ? {
                causation: {
                  variant: "request",
                  requestId: cause.causeRef,
                  correlationId: state.correlationId,
                } as const,
              }
            : { causation: { variant: "root", correlationId: state.correlationId } as const }),
      ...(stageEvidence === undefined ? {} : { stageEvidence }),
      ...(reasonRef === undefined ? {} : { reasonRef }),
    });
    if ((next.tag === "paused") !== (state.item.tag === "paused")) this.pauses += 1;
    state.item = next;
    await this.#perform(effects, cause && "operationId" in cause ? undefined : cause);
  }

  /** Stores the move from the item's present state. Until when it waits for CI is stored with every move, so none outlives it. */
  async #record(
    to: ItemState,
    what: Pick<TransitionRecordRequest, "commandKey" | "causation" | "stageEvidence" | "reasonRef" | "enteredStage">,
  ): Promise<void> {
    const { state } = this;
    const { projectId, itemId, item, ciWaitUntil, roundRetry } = state;
    const failure = state.roundFailure?.failure;
    const showFailure =
      failure &&
      ((roundRetry?.reason === failure.reason && (to.tag === "running" || to.tag === "paused")) ||
        (to.tag === "paused" && what.reasonRef === failure.reason));
    this.pendingMove = to;
    const receipt = await this.call.recordTransition({
      projectId,
      itemId,
      fromState: item.tag,
      toState: to.tag,
      expectedRevision: state.revision ?? 0,
      ...what,
      ...(ciWaitUntil === null || isOver(to) ? {} : { ciWaitUntil: new Date(ciWaitUntil).toISOString() }),
      ...(roundRetry && item.tag === "running" && to.tag === "running" && { roundRetry }),
      ...(showFailure && { roundFailure: failure }),
    });
    delete this.pendingMove;
    state.revision = receipt.revision;
  }

  recordOutputs(stageEvidence: StageEvidence) {
    return this.#record(this.state.item, {
      causation: { variant: "root", correlationId: this.state.correlationId },
      stageEvidence,
    });
  }

  /** The running item goes into a stage. Its owner sees which, and the stage's evidence is checked against it. */
  async enterStage(
    enteredStage: NonNullable<TransitionRecordRequest["enteredStage"]>,
    returned: boolean,
  ): Promise<void> {
    const { state } = this;
    const history = state.roundHistory;
    const scopeRound =
      returned &&
      history?.ends.at(-1)?.reason === "review_objection" &&
      history.ends.filter(({ reason }) => reason === "review_objection").length >= 3;
    // An end that didn't count leaves the count of an earlier one, which the writer has thought about already.
    const thinking =
      scopeRound ||
      (history &&
        history.count % 3 === 0 &&
        (state.enteringRound || returned) &&
        (!state.round || countsAsTry(state.round.reason)));
    await this.#record(state.item, {
      causation: { variant: "root", correlationId: state.correlationId },
      enteredStage: history && thinking ? { ...enteredStage, roundHistory: history } : enteredStage,
      ...(state.enteringRound && state.round && { reasonRef: state.round.reason }),
    });
    state.roundStartedAt ??= Date.now();
    delete state.enteringRound;
  }

  /** Sets until when the item waits for CI, or null. A pause or an end in the meantime is stored on its own. */
  async waitsForCi(until: WorkItemState["ciWaitUntil"]): Promise<void> {
    const { state } = this;
    if (state.ciWaitUntil === until) return;
    state.ciWaitUntil = until;
    if (state.item.tag === "running")
      await this.#record(state.item, { causation: { variant: "root", correlationId: state.correlationId } });
  }

  /** Store the scheduled retry while the item is between rounds. */
  async waitsForRound(retry: WorkItemState["roundRetry"], commandKey?: string): Promise<void> {
    const { state } = this;
    if (retry) state.roundRetry = retry;
    else delete state.roundRetry;
    if (state.item.tag === "running")
      await this.#record(
        state.item,
        commandKey === undefined
          ? { causation: { variant: "root", correlationId: state.correlationId } }
          : { commandKey },
      );
  }

  /** Ends the cancelled item under the command that cancelled it. `left` says what stayed behind in its repository. */
  async finishCancel(left: EndReason | null): Promise<void> {
    const cause = this.#cancelCause;
    if (!cause) throw ApplicationFailure.nonRetryable("no cancellation cause", "invalid_transition");
    if (left !== null) this.state.lastEscalation = left;
    if ("causeRef" in cause)
      return this.item({ type: "cancel_finished" }, cause, undefined, this.state.lastEscalation ?? undefined);
    return this.item({ type: "cancel_finished" }, left ? { ...cause, reason: left } : cause);
  }

  async stage(event: StageEvent): Promise<StageState> {
    if (this.state.stage === null) throw ApplicationFailure.nonRetryable("no stage is open", "invalid_transition");
    const { state, effects } = accepted<StageState>(stageTransition(this.state.stage, event));
    this.state.stage = state;
    await this.#perform(effects);
    return state;
  }

  /** False when the task does not accept the event, which then changes nothing. */
  async task(assignmentId: AssignmentId, event: TaskEvent, cause?: Cause): Promise<boolean> {
    const { tasks } = this.state;
    const before = tasks[assignmentId];
    if (before === undefined) return false;
    const moved = taskTransition(before, event);
    if (!moved.ok) return false;
    const after = moved.value.state;
    tasks[assignmentId] = after;
    if (before.tag === "waiting_quota") {
      this.#notStopped(before.runId);
      if (after.tag === "ready") this.state.replacements += 1;
    }
    // The run is told first, so an outage of the leases cannot keep it working.
    try {
      await this.#perform(moved.value.effects, cause);
      if (before.tag === "waiting_human_step" && after.tag === "cancelled")
        await this.#withdraw(before.stepId, assignmentId);
    } finally {
      const release = leaseRelease(before, after, this.#verificationHoldMs());
      if (release !== null) await this.call.releaseLeases(release);
    }
    return true;
  }

  /** `checkInTriggerId` names a check-in prepared before the effect; without it the check-in is a new one. */
  async #perform(effects: readonly WorkEffect[], cause?: Cause, checkInTriggerId?: Id): Promise<void> {
    for (const effect of effects) {
      switch (effect.kind) {
        case "cancel_task":
          await this.task(effect.assignmentId, { type: "task_cancelled" }, cause);
          break;
        case "cancel_run":
          await this.commandRun(effect.runId, "cancel", cause ?? { causeRef: this.state.itemId });
          break;
        case "item_event":
          await this.item({ type: effect.event });
          break;
        case "assess_checkin": {
          const { projectId, itemId } = this.state;
          const triggerId = checkInTriggerId ?? uuid4();
          await this.call.assessCheckIn({ projectId, itemId, triggerId, trigger: effect.reason });
          break;
        }
        // `task` does these from the change of state itself, which names the run and the waiter.
        case "release_run_leases":
        case "hold_leases_for_verification":
        case "release_verification_leases":
        case "cancel_human_step":
        // The held slots are the running tasks; the session gives back its own.
        case "release_turn_slot":
        // The traversal does these in its own order.
        case "select_admission":
        case "select_stage_runtime":
        case "fence_traversal_runs":
        case "create_assignments":
        case "request_gates":
        case "start_observe_window":
        // The stored end does it: `recordTransition` closes the approvals of an item that has ended.
        case "void_approvals":
        // No declared call carries these.
        case "record_fact":
        case "admit_linked":
        case "signal_waiter":
          break;
      }
    }
  }

  async intake(event: IntakeEvent, checkInTriggerId?: Id): Promise<IntakeState["tag"]> {
    const { state, effects } = accepted<IntakeState>(intakeTransition(this.state.intake, event));
    this.state.intake = state;
    await this.#perform(effects, undefined, checkInTriggerId);
    return state.tag;
  }

  /** Unwind the stage before cleaning up its children. Only old histories recorded a failure here. */
  async stop(reason: EndReason): Promise<never> {
    this.state.lastEscalation = reason;
    if (roundsEnabled()) throw new RoundEnded(reason);
    await this.item({ type: "pipeline_stopped", reasonRef: reason });
    throw new ItemEnded();
  }

  // Runs

  /** Only a single-writer stage uses the last child's identity. */
  lastRunId?: RunId;
  #helper: ActiveHelper | undefined;
  part?: Part;

  /** Ends every task that has not ended, and through it its run, leases and human step. Each is tried; then failures throw. */
  async cancelTasks(causeRef: Id): Promise<void> {
    const failed: string[] = [];
    for (const { assignmentId, tag } of this.taskStates()) {
      // The old child and its leases are already gone. Selecting a new runtime must not lift an owner's stop.
      if (tag === "waiting_quota" && this.#revoked) continue;
      try {
        await this.task(assignmentId, { type: "task_cancelled" }, { causeRef });
      } catch (error) {
        failed.push(`${assignmentId} (${reasonOf(error)})`);
      }
    }
    if (failed.length > 0)
      throw ApplicationFailure.nonRetryable(`cleanup failed for ${failed.join(", ")}`, "cleanup_failed");
  }

  /** Every run child has closed and every setup request is answered. No stage or restart comes before. */
  joinRuns(): Promise<void> {
    return this.waitUntil(() => this.openRuns().length === 0 && !this.asksForSetup());
  }

  /**
   * Applies a revocation as soon as it is known, also while paused: the runs are fenced, then cancelled with their
   * tasks, so no result of theirs counts. Between stages, and once a ship step may have been sent, it changes
   * nothing: the next selection sees it, and an effect that has begun must be brought to its end.
   */
  async revoke(release: ReleaseRevoked): Promise<void> {
    const { revocationId, componentDigest, affectedManifestRefs } = release;
    const { stage, operation } = this.state;
    if (stage === null || stage.tag === "pending" || stage.tag === "exited" || isOver(this.state.item)) return;
    if (this.reviewReturn && this.reviewReturn !== "available" && stage.tag === "gating") {
      if (affectedManifestRefs.some((ref) => stage.componentDigests.includes(ref))) this.reviewReturn.revoked = release;
      return;
    }
    if (this.outsideMerged || (operation !== null && operation.tag !== "planned")) {
      this.#deferred = release;
      return;
    }
    if (stage.tag !== "blocked_runtime") {
      const { tag } = await this.stage({ type: "runtime_revoked", digests: affectedManifestRefs });
      if (tag !== "resolving_runtime") return;
    }
    this.#revoked = { variant: "runtime_revoked", revocationId, revokedDigest: componentDigest };
    this.state.approval = null;
    this.state.operation = null;
    for (const [runId] of this.openRuns()) await this.fenceRun(runId, revocationId);
    for (const task of this.taskStates()) {
      if ("runId" in task && task.runId !== null)
        this.state.revokedRuns = { ...this.state.revokedRuns, [task.assignmentId]: task.runId };
    }
    await this.cancelTasks(revocationId);
  }

  /** The effect was closed and the stage begins another, which must not run under a runtime revoked meanwhile. */
  async operationClosed(): Promise<void> {
    this.state.operation = null;
    const deferred = this.#deferred;
    this.#deferred = null;
    if (deferred) await this.revoke(deferred);
  }

  taskStates(): TaskState[] {
    return Object.values(this.state.tasks);
  }

  openRuns(): [RunId, AssignmentId][] {
    return Object.entries(this.state.runs) as [RunId, AssignmentId][];
  }

  /** Follows a started child to its end; whatever that is, the run is closed once. */
  follow(runId: RunId, result: Promise<unknown>, byRole: boolean, selector?: RunStart["delegation"]): void {
    this.lastRunId = runId;
    if (selector?.variant === "helper") this.#helper = { index: selector.partIndex, runId };
    this.#closed.push(
      result.catch((error: unknown) => {
        // Noted at once: an item whose workflow fails runs no job any more, and still has to say it.
        if (endedBy(error, SHOWN)) this.state.unfinishable = SHOWN;
      }),
    );
    result.then(
      (outcome) => this.post("result", () => this.#closeRun(runId, byRole, outcome as RunOutcome)),
      (error) => this.post("result", () => this.#closeRun(runId, byRole, null, error)),
    );
  }

  /** Waits for the runs alone, without the jobs, which may be what failed. */
  async runsClosed(): Promise<void> {
    await Promise.all(this.#closed);
  }

  async #closeRun(runId: RunId, byRole: boolean, returned: RunOutcome | null, error?: unknown): Promise<void> {
    const outcome = returned ?? unprovenOutcome(error);
    const { runs, tasks } = this.state;
    const assignmentId = runs[runId];
    if (!assignmentId) return;
    delete runs[runId];
    const task = tasks[assignmentId];
    const own = task && "runId" in task && task.runId === runId ? task : undefined;
    if (byRole && returned && returned.runId !== runId) return this.#endsWith("run_end_unproven");
    if (byRole && outcome?.variant === "superseded") {
      // Only a normal return proves teardown. Error details can describe the same decision without that proof.
      if (!returned || outcome.cause !== "failover_decided" || outcome.successorRunId !== undefined)
        return this.#endsWith("run_end_unproven");
      if (own?.tag === "running") {
        const cancelled = Object.values(this.state.commands).some(
          ({ command, answer }) =>
            command.variant === "cancel" && command.runId === runId && answer?.variant === "applied",
        );
        if (cancelled) this.givenUp ??= "unfinishable";
        // Several children can close before the next start. Each waiting task reserves one replacement.
        const waiting = this.taskStates().filter((t) => t.tag === "waiting_quota").length;
        if (cancelled || this.state.replacements + waiting < MAX_REPLACEMENTS) {
          await this.task(assignmentId, { type: "binding_exhausted" });
          if (this.state.stoppedRuns.includes(runId)) await this.#holdReplacement();
          return;
        }
      }
    }
    this.#notStopped(runId);
    // The owner has to find out how the value got there, so the item says it. `follow` has noted it.
    if (endedBy(error, SHOWN)) return;
    for (const reason of ["change_unscannable", "scan_unavailable"] as const) {
      const refusal = endedBy(error, reason);
      if (!refusal) continue;
      if (!saysSafe(returned, error)) return this.#endsWith("run_end_unproven");
      const detail = refusal.details?.[0];
      return this.#endsWith(
        typeof detail === "string" && detail.length <= 85 && /^[A-Za-z0-9._-]+(?::[A-Za-z0-9._~-]+)?$/.test(detail)
          ? `${reason}:${detail}`
          : reason,
      );
    }
    const secret = endedBy(error, "secret_detected");
    if (secret) {
      const detail = secret.details?.[0];
      return this.#endsWith(typeof detail === "string" ? `secret_detected:${detail}` : "secret_detected");
    }
    for (const reason of [
      "brief_withheld",
      "report_withheld",
      "invalid_brief",
      "invalid_report",
      "invalid_bug_result",
      "bug_result_withheld",
      "task_text_unsafe",
      "task_text_unusable",
    ] as const)
      if (endedBy(error, reason)) return this.#endsWith(reason);
    if (endedBy(error, "journal_unread")) return this.#endsWith("journal_unread");
    if (this.#helper?.runId === runId) {
      for (const reason of SPEND) if (endedBy(error, reason)) return this.#endsWith(reason);
      if (!saysSafe(returned, error, true) || (returned && returned.runId !== runId))
        return this.#endsWith("run_end_unproven");
      const { index, stop } = this.#helper;
      this.#helper = undefined;
      const outcome =
        returned?.variant === "completed"
          ? "done"
          : endedBy(error, "out_of_scope")
            ? "out_of_scope"
            : returned?.variant === "cancelled" && stop
              ? stop
              : "failed";
      this.part = { index, runId, outcome };
      if (own?.tag === "running") await this.task(assignmentId, runEnded(returned));
      else if (own) await this.task(assignmentId, { type: "task_cancelled" }, { causeRef: "unfinishable" });
      return;
    }
    const unprepared = own && this.#unprepared(returned, error);
    // A plan review waits for its preparation, too, unless the run can't show that work may go on without it.
    if (unprepared && (!this.#mayFail() || (this.#reviewsPlan() && saysSafe(returned, error))))
      return this.#endsWith(unprepared);
    if (own && !this.#mayFail()) {
      for (const reason of [...SPEND, ...STUCK]) if (endedBy(error, reason)) return this.#endsWith(reason);
      // The run cannot switch, or the item has used its last replacement.
      if (outcome?.variant === "superseded") {
        this.#endsWith("run_needs_another_provider");
        return;
      }
      // Every new run would meet the same thing. The detail tells the owner, or the factory's makers, what was seen.
      for (const type of MISFITS) {
        const detail = endedBy(error, type)?.details?.[0];
        if (typeof detail === "string") {
          this.#endsWith(`${type}:${detail}`);
          return;
        }
      }
      // Only a resumed run fails like this. The agent did nothing wrong, so the reason must not blame it.
      for (const type of NOT_RESUMED) {
        if (endedBy(error, type)) {
          this.#endsWith(`run_not_resumed:${type}`);
          return;
        }
      }
    }
    // A task that fails here for good ends the item anyway.
    const last = own?.tag === "running" && outcome?.variant !== "completed" && !this.#mayFail();
    if (!last && !saysSafe(returned, error)) {
      this.state.unfinishable ??= "run_end_unproven";
      return;
    }
    // A wait for something else is not a request for failover.
    if (own && own.tag !== "running" && outcome?.variant === "superseded") this.givenUp ??= "unfinishable";
    // A run that ended while its task waits is succeeded when the wait ends.
    if (own?.tag === "running") await this.task(own.assignmentId, runEnded(outcome));
  }

  #endsWith(reason: EndReason): void {
    if (this.shown() === null) this.state.unfinishable = reason;
  }

  /** An agent was shown a protected value. Whatever else ends the item, this is the reason that the owner has to see. */
  shown(): typeof SHOWN | null {
    return this.state.unfinishable === SHOWN ? SHOWN : null;
  }

  /** Why no session could be prepared. Without the name of a check the host was away, or no account or slot was free. */
  #unprepared(returned: RunOutcome | null, error: unknown): EndReason | undefined {
    const check: unknown = endedBy(error, PREPARATION_FAILED)?.details?.[0];
    if (typeof check === "string") return `${PREPARATION_FAILED}:${check}`;
    if (returned?.variant !== "failed" || returned.cause === "recovery_exhausted" || !preparationReasonEnabled())
      return;
    return returned.cause === "provision_failed" ? PREPARATION_FAILED : `${PREPARATION_FAILED}:${returned.cause}`;
  }

  #reviewsPlan(): boolean {
    return this.state.workDefinition.typeId === "research" && this.state.stage?.traversal.stageId === "review";
  }

  /** The work type goes on to another stage when this one fails, so no run's failure ends the item. */
  #mayFail(): boolean {
    const stageId = this.state.stage?.traversal.stageId;
    return (
      stageId !== undefined && (this.#reviewsPlan() || failureLeadsOn(this.state.workDefinition, stageId) !== undefined)
    );
  }

  /** Tells the open runs to end, and waits until they have. One that had completed before still hands its result in. */
  async endRuns(causeRef: Id): Promise<void> {
    await this.tellRuns(causeRef);
    await this.joinRuns();
  }

  async tellRuns(causeRef: Id): Promise<void> {
    for (const [runId] of this.openRuns()) await this.commandRun(runId, "cancel", { causeRef });
  }

  async commandRun(runId: RunId, kind: RunCommandSignal["kind"], cause: Cause): Promise<void> {
    const { projectId, runs } = this.state;
    if (runs[runId] === undefined) return;
    if (kind === "cancel" && this.#helper?.runId === runId) {
      if ("commandKey" in cause) this.#helper.stop ??= "cancelled";
      else
        this.#helper.stop ??=
          cause.causeRef === "helper_time_over" || cause.causeRef === "stage_time_over" ? "time_up" : "failed";
    }
    const command: RunCommandSignal = { projectId, kind, ...cause };
    await this.#signal(() => signalExternal("session.runCommand.v1", `run/${runId}`, command));
  }

  async fenceRun(runId: RunId, causeRef: Id): Promise<void> {
    const { projectId } = this.state;
    await this.#signal(() =>
      signalExternal("session.runFenced.v1", `run/${runId}`, { projectId, reason: "revoked", causeRef }),
    );
  }

  /**
   * No accepted stage has a check-in gate, so nobody looks at a due check-in. The run takes no turn until it is
   * answered, so it is released and that is recorded.
   */
  async releaseCheckIn({ runId, assignmentId, trigger, triggerId = uuid4() }: CheckInOccurrence): Promise<void> {
    const open = this.openRuns().find(([id, owner]) => (runId === undefined ? owner === assignmentId : id === runId));
    if (open === undefined) return;
    const [openId, owner] = open;
    this.state.releasedCheckIns.push({ runId: openId, trigger, triggerId });
    const { projectId } = this.state;
    const release: CheckInGateSignal = { variant: "release", projectId, assignmentId: owner, triggerId };
    await this.#signal(() => signalExternal("session.checkInGate.v1", `run/${openId}`, release));
  }

  /**
   * A stopped run whose provider is gone waits for a successor. None is started, so the run ends, and the item with it
   * unless its stage may fail.
   */
  async refuseSuccessor(runId: RunId, assignmentId: AssignmentId): Promise<void> {
    const { runs } = this.state;
    if (runs[runId] !== assignmentId) return;
    if (this.#helper?.runId === runId) return this.commandRun(runId, "cancel", { causeRef: "unfinishable" });
    if (this.#mayFail()) this.givenUp ??= "unfinishable";
    else this.#endsWith("run_needs_another_provider");
  }

  /** A signal to a child that already closed has nothing left to do. */
  async #signal(send: () => Promise<void>): Promise<void> {
    this.state.effectSeq += 1;
    try {
      await send();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  // Human steps. The waiters are the tasks in `waiting_human_step`; several may wait for one step.

  #verificationHoldMs(): number | undefined {
    const stageId = this.state.stage?.traversal.stageId;
    return this.state.workDefinition.stages.find((s) => s.stageId === stageId)?.verificationHold?.maxWaitHoldMs;
  }

  asksForSetup(): boolean {
    return this.#setupRequests > 0;
  }

  owesSetup(assignmentId: AssignmentId): boolean {
    return Object.hasOwn(this.state.setups, assignmentId);
  }

  /** The answer is handled even when a revocation or cancel ends this wait first, so the step is then withdrawn. */
  async requestSetup(request: HumanStepRequest): Promise<void> {
    this.#setupRequests += 1;
    const answered = this.call
      .requestHumanStep(request)
      .then((answer) => this.post("step", () => this.#setupAnswered(request.assignmentId, answer)))
      .finally(() => {
        this.#setupRequests -= 1;
      });
    await this.during(answered);
  }

  async #setupAnswered(assignmentId: AssignmentId, answer: { stepId: Id } | HumanStepRefusal): Promise<void> {
    const { setups } = this.state;
    if ("refused" in answer) {
      this.state.lastRefusal = answer;
      delete setups[assignmentId];
      return;
    }
    const { stepId } = answer;
    if (this.#ended(assignmentId, stepId)?.by === "closed") {
      delete setups[assignmentId];
      return;
    }
    setups[assignmentId] = { stepId };
    // The desk's own answer, unlike a late signal, makes the task a waiter again.
    this.#forget(assignmentId, stepId);
    await this.openHumanStep(stepId, assignmentId);
  }

  /** Admission owns this child alone. Its result, never the closing signal, lets the same intake try again. */
  async restoreAccess(intakeId: Id) {
    const { projectId, itemId, continuedRuns } = this.state;
    const assignmentId = intakeId as AssignmentId;
    const scope = { projectId, itemId, assignmentId };
    const commandId = (roundsEnabled() ? `access-${continuedRuns}-${intakeId}` : intakeId) as CommandId;
    const answer = await this.finish(
      this.call.requestHumanStep({
        scope,
        assignmentId,
        commandId,
        origin: {
          variant: "missing_credential",
          bindingRef: "repository_read",
          effectClass: "repository_read",
          reason: "binding_failing",
        },
      }),
    );
    if ("refused" in answer) {
      this.state.lastRefusal = answer;
      await this.waitUntil(() => true);
      return "access_step_refused";
    }

    // Even a late answer owns a waiter. Start it before observing a cancel so we can withdraw and drain it.
    const { stepId } = answer;
    this.state.effectSeq += 1;
    const child = await this.finish(
      startChild("humanDesk.HumanStepWorkflow.v1", {
        workflowId: `hs/${stepId}`,
        workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
        parentClosePolicy: ParentClosePolicy.TERMINATE,
        args: [{ stepId, scope }],
      }),
    );
    const result = child.result() as Promise<VerifiedHumanOutcome>;
    try {
      const outcome = await this.during(result);
      return outcome.variant === "done" && outcome.stepId === stepId ? "done" : "access_step_cancelled";
    } catch (error) {
      if (error instanceof ItemEnded) {
        await this.#withdraw(stepId, assignmentId);
        // A failed child leaves its row to the transaction that ends the item.
        await this.finish(result.catch(() => {}));
      }
      throw error;
    }
  }

  /** A task waits for a step: the step's workflow runs (this item may be its second waiter) and the task waits. */
  async openHumanStep(stepId: Id, assignmentId: AssignmentId): Promise<void> {
    if (this.#waitsFor(assignmentId, stepId) || this.#ended(assignmentId, stepId)) return;
    const { projectId, itemId, runs, tasks } = this.state;
    this.state.effectSeq += 1;
    try {
      await startChild("humanDesk.HumanStepWorkflow.v1", {
        workflowId: `hs/${stepId}`,
        workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
        parentClosePolicy: ParentClosePolicy.ABANDON,
        args: [{ stepId, scope: { projectId, itemId, assignmentId } }],
      });
    } catch (error) {
      // Already there: this item is one more waiter for a shared step. The workflow SDK does not export the class.
      if (!(error instanceof Error) || error.name !== "WorkflowExecutionAlreadyStartedError") throw error;
    }
    // While the item is paused a run may outlive its last wait and ask again before its task runs again.
    const task = tasks[assignmentId];
    if (task?.tag === "ready" && task.runId !== null && runs[task.runId] !== undefined) {
      await this.task(assignmentId, { type: "run_started", runId: task.runId });
    }
    const verificationHold = this.#verificationHoldMs() !== undefined;
    const waits = await this.task(assignmentId, { type: "human_step_opened", stepId, verificationHold });
    if (!waits) await this.#withdraw(stepId, assignmentId);
  }

  async closeHumanStep(closed: HumanStepClosedSignal): Promise<void> {
    const { assignmentId, outcome } = closed;
    const { stepId } = outcome;
    const { setups } = this.state;
    const waits = this.#waitsFor(assignmentId, stepId);
    // A step that was done as its waiter was withdrawn is still done; a cancelled one settles only an open wait.
    if (setups[assignmentId]?.stepId === stepId && (waits || outcome.variant === "done")) delete setups[assignmentId];
    if (outcome.variant === "done") this.#forget(assignmentId, stepId);
    this.#end(assignmentId, stepId, "closed");
    if (!waits) return;
    await this.task(assignmentId, { type: outcome.variant === "done" ? "human_step_done" : "human_step_cancelled" });
  }

  #ended(assignmentId: AssignmentId, stepId: Id): WorkItemState["endedSteps"][number] | undefined {
    return this.state.endedSteps.find((ended) => ended.assignmentId === assignmentId && ended.stepId === stepId);
  }

  #forget(assignmentId: AssignmentId, stepId: Id): void {
    const { endedSteps } = this.state;
    this.state.endedSteps = endedSteps.filter((s) => s.assignmentId !== assignmentId || s.stepId !== stepId);
  }

  #end(assignmentId: AssignmentId, stepId: Id, by: "closed" | "withdrawn"): void {
    if (this.#ended(assignmentId, stepId) === undefined) this.state.endedSteps.push({ assignmentId, stepId, by });
  }

  #waitsFor(assignmentId: AssignmentId, stepId: Id): boolean {
    const { tasks } = this.state;
    const task = tasks[assignmentId];
    return task?.tag === "waiting_human_step" && task.stepId === stepId;
  }

  #withdraw(stepId: Id, assignmentId: AssignmentId): Promise<void> {
    this.#end(assignmentId, stepId, "withdrawn");
    const { projectId } = this.state;
    return this.#signal(() =>
      signalExternal("humanDesk.stepWithdrawn.v1", `hs/${stepId}`, { projectId, stepId, assignmentId }),
    );
  }

  // Owner commands

  async #holdReplacement(cause?: Cause): Promise<boolean> {
    if (this.state.item.tag !== "running") return false;
    await this.item({ type: "human_pause" }, cause);
    this.#pausedForReplacement = true;
    return true;
  }

  #holdsReplacement(): boolean {
    const { runs, stoppedRuns } = this.state;
    return stoppedRuns.some((id) => !runs[id]);
  }

  #notStopped(runId: RunId): void {
    this.state.stoppedRuns = this.state.stoppedRuns.filter((stopped) => stopped !== runId);
  }

  /** Reserves the key before anything is awaited, so Updates that share it share one execution and its answer. */
  async submit(command: OwnerCommand): Promise<OwnerCommandDisposition> {
    const { commands } = this.state;
    const key = command.commandKey;
    if (commands[key] === undefined) {
      commands[key] = { command, answer: null };
      this.post("first", async () => {
        try {
          commands[key] = { command, answer: await this.#execute(command) };
        } catch (error) {
          commands[key] = {
            command,
            answer: { variant: "declined", decline: { code: "stale_revision", recovery: { variant: "none" } } },
          };
          throw error;
        }
      });
    }
    await condition(() => commands[key]?.answer != null);
    return commands[key]?.answer as OwnerCommandDisposition;
  }

  /** Checks again: the item may have moved since the Update was accepted. */
  async #execute(command: OwnerCommand): Promise<OwnerCommandDisposition> {
    const refusal = commandRefusal(command, this.state);
    if (refusal !== null) {
      return { variant: "declined", decline: { code: refusal.code, recovery: { variant: "none" } } };
    }
    await this.#carryOut(command);
    return { variant: "applied", operationRef: command.commandKey };
  }

  async #carryOut(command: OwnerCommand): Promise<void> {
    const { state } = this;
    const reason = "reasonRef" in command ? command.reasonRef : undefined;
    const cause: Cause = { commandKey: command.commandKey, ...(reason === undefined ? {} : { reason }) };
    if ("runId" in command && command.runId !== undefined) {
      this.#notStopped(command.runId);
      const waiting = !state.runs[command.runId];
      if (command.variant === "stop") {
        state.stoppedRuns = [...state.stoppedRuns, command.runId];
        if (waiting && (await this.#holdReplacement(cause))) return;
      } else if (waiting) {
        if (command.variant === "cancel") this.givenUp ??= "unfinishable";
        if (this.#pausedForReplacement && (command.variant === "cancel" || !this.#holdsReplacement())) {
          this.#pausedForReplacement = false;
          return this.item({ type: "human_resume" }, cause);
        }
      }
      // Store before signalling. An earlier resume must not undo a stop, nor an earlier cancel a resume.
      if (command.variant === "resume" || command.variant === "stop")
        await this.#record(state.item, { commandKey: command.commandKey });
      return this.commandRun(command.runId, command.variant, cause);
    }
    if (isStarting(state.item) && command.variant !== "cancel" && command.variant !== "request_migration") {
      if (command.variant === "resume") delete state.pauseAtStart;
      else state.pauseAtStart = command.commandKey;
      return;
    }
    switch (command.variant) {
      case "pause":
        return this.item({ type: "human_pause" }, cause);
      case "stop":
        state.runsStopped = true;
        for (const [runId] of this.openRuns()) await this.commandRun(runId, "stop", cause);
        return this.item({ type: "human_pause" }, cause);
      case "resume":
        if (state.item.tag === "running" && state.roundRetry) return this.waitsForRound(undefined, command.commandKey);
        if (state.runsStopped) for (const [runId] of this.openRuns()) await this.commandRun(runId, "resume", cause);
        state.runsStopped = false;
        this.#pausedForReplacement = false;
        if (this.#holdsReplacement())
          state.stoppedRuns = state.stoppedRuns.filter((id) => state.runs[id] !== undefined);
        return this.item({ type: "human_resume" }, cause);
      case "cancel": {
        const openTasks = this.taskStates().map((task) => task.assignmentId);
        return this.item({ type: "human_cancel", openTasks }, cause);
      }
      case "request_migration":
        state.migrations.push({
          checkKey: { variant: "command", commandKey: command.commandKey },
          target: { variant: "planned", targetManifestRef: command.targetManifestRef, planRef: command.planRef },
        });
        return;
    }
  }
}

/** The innermost message: the SDK wraps a failed call in one that only says so. */
export function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? reasonOf(error.cause) : error.message;
}

/** The cause of a failed run that carries this fixed reason, if one does. */
function endedBy(error: unknown, type: string): ApplicationFailure | undefined {
  if (!(error instanceof Error)) return undefined;
  return error instanceof ApplicationFailure && error.type === type ? error : endedBy(error.cause, type);
}

const SHOWN = "protected_value_shown";
/** The agent's program isn't what the factory can work with. */
const MISFITS = ["unknown_frame", "program_mismatch"] as const;
/** No agent began, because the run's session could not be prepared. */
const PREPARATION_FAILED = "preparation_failed";
/** A run that the owner stopped got no new session. */
const NOT_RESUMED = ["provision_failed", "auth_isolation_unsupported"] as const;
/** What several fresh starts of the same run did not change. */
const STUCK = ["progress_silent", "progress_loop", "protected_path"] as const;
const SPEND = ["spend_limit", "spend_unknown"] as const;

/**
 * Whether the run itself says that work may go on without it: nothing of it can write any more, and no turn of it may
 * have shown a protected value. Every end that doesn't say so, whatever it is, counts as one that nobody may pass over.
 */
function saysSafe(returned: RunOutcome | null, error: unknown, helper = false): boolean {
  // A run returns its outcome only then, or when it completed before anybody cancelled it. Otherwise it fails.
  if (returned !== null) return true;
  return [
    ...(helper ? ["out_of_scope"] : []),
    ...MISFITS,
    PREPARATION_FAILED,
    ...STUCK,
    ...NOT_RESUMED,
    ...SPEND,
    "quota_retries_exhausted",
    "quota_reset_too_far",
    "change_unscannable",
    "scan_unavailable",
  ].some((type) => {
    const said: unknown = endedBy(error, type)?.details?.[1];
    return typeof said === "object" && said !== null && "safe" in said && said.safe === true;
  });
}

/** How a run ended that couldn't show that work may go on without it. */
function unprovenOutcome(error: unknown): RunOutcome | null {
  const outcome: unknown = endedBy(error, "run_end_unproven")?.details?.[0];
  return isOutcome(outcome) ? outcome : null;
}

function isOutcome(value: unknown): value is RunOutcome {
  return typeof value === "object" && value !== null && "variant" in value && "runId" in value;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && /not ?found|already completed/i.test(error.message);
}
