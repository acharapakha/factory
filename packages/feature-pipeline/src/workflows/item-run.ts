// One item's state and the only code that changes it. Handlers put jobs in the inbox and the workflow runs
// them one at a time at its waits, so nothing races: a command runs once and a child is released once.

import type {
  BoundIntakeSignal,
  HumanStepClosedSignal,
  Id,
  OwnerCommand,
  OwnerCommandDisposition,
  RunCommandSignal,
  RunOutcome,
} from "@acharapakha/factory-contracts";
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
  type WorkEffect,
} from "@acharapakha/factory-domain-work";
import type { AssignmentId, CommandId, Result, RunId } from "@acharapakha/factory-kernel";
import { ApplicationFailure, condition, ParentClosePolicy, uuid4, WorkflowIdReusePolicy } from "@temporalio/workflow";
import { commandRefusal, hasEnded, leaseRelease, runEnded } from "./decisions.ts";
import { signalExternal, startChild } from "./generated/calls.ts";
import { declaredCalls } from "./io.ts";
import type { WorkItemState } from "./types.ts";

/** Thrown at a wait once the item has ended, to leave whatever was going on. */
export class ItemEnded extends Error {}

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
  readonly call = declaredCalls(() => {
    this.state.effectSeq += 1;
  });
  /** The last intake signal not yet assessed. */
  intakeSignal: BoundIntakeSignal | null = null;
  readonly #inbox: (() => Promise<void>)[] = [];

  constructor(state: WorkItemState) {
    this.state = state;
  }

  takeIntakeSignal(): Id {
    const signal = this.intakeSignal;
    this.intakeSignal = null;
    if (signal === null) throw ApplicationFailure.nonRetryable("no intake signal", "invalid_request");
    return signal.intakeId;
  }

  // Waiting

  post(job: () => Promise<void>): void {
    this.#inbox.push(job);
  }

  /** Runs jobs until `done` holds with none left, or `ms` passed. */
  async settle(done: () => boolean, ms?: number): Promise<void> {
    const until = ms === undefined ? null : Date.now() + ms;
    for (;;) {
      const job = this.#inbox.shift();
      if (job !== undefined) {
        await job();
        continue;
      }
      if (done() || (until !== null && Date.now() >= until)) return;
      const wake = () => this.#inbox.length > 0 || done();
      await (until === null ? condition(wake) : condition(wake, until - Date.now()));
    }
  }

  /** `settle` for a living item: throws `ItemEnded` once it has ended. */
  async waitUntil(done: () => boolean, ms?: number): Promise<void> {
    await this.settle(() => hasEnded(this.state.item) || done(), ms);
    if (hasEnded(this.state.item)) throw new ItemEnded();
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

  /** Passes when the item runs; called before anything new starts, so a pause or cancel takes hold there. */
  running(): Promise<void> {
    return this.waitUntil(() => this.state.item.tag === "running");
  }

  // Machines

  async item(event: ItemEvent, cause?: Cause): Promise<void> {
    const { state } = this;
    const from = state.item.tag;
    const { state: next, effects } = accepted<ItemState>(itemTransition(state.item, event));
    state.item = next;
    const { projectId, itemId, correlationId } = state;
    const receipt = await this.call.recordTransition({
      projectId,
      itemId,
      fromState: from,
      toState: next.tag,
      causation:
        cause && "commandKey" in cause
          ? { variant: "command", commandId: cause.commandKey as CommandId, correlationId }
          : { variant: "root", correlationId },
    });
    state.revision = receipt.revision;
    await this.#perform(effects, cause);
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
    // The run is told first, so an outage of the leases cannot keep it working.
    await this.#perform(moved.value.effects, cause);
    if (before.tag === "waiting_human_step" && after.tag === "cancelled")
      await this.#withdraw(before.stepId, assignmentId);
    const release = leaseRelease(before, after, this.#verificationHoldMs());
    if (release !== null) await this.call.releaseLeases(release);
    return true;
  }

  async #perform(effects: readonly WorkEffect[], cause?: Cause): Promise<void> {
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
          await this.call.assessCheckIn({ projectId, itemId, triggerId: uuid4(), trigger: effect.reason });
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
        // No declared call carries these.
        case "record_fact":
        case "void_approvals":
        case "admit_linked":
        case "signal_waiter":
          break;
      }
    }
  }

  async intake(event: IntakeEvent): Promise<IntakeState["tag"]> {
    const { state, effects } = accepted<IntakeState>(intakeTransition(this.state.intake, event));
    this.state.intake = state;
    await this.#perform(effects);
    return state.tag;
  }

  /** The item stops for good, as failed. */
  async stop(reason: string): Promise<never> {
    await this.running();
    this.state.lastEscalation = reason;
    await this.item({ type: "pipeline_stopped", reasonRef: reason });
    throw new ItemEnded();
  }

  // Runs

  /** Ends every task that has not ended, and through it its run, leases and human step. */
  async cancelTasks(causeRef: Id): Promise<void> {
    for (const { assignmentId } of this.taskStates()) {
      await this.task(assignmentId, { type: "task_cancelled" }, { causeRef });
    }
  }

  /** Every run child has closed. A stage is not left before, so no run outlives its owner. */
  joinRuns(): Promise<void> {
    return this.waitUntil(() => this.openRuns().length === 0);
  }

  taskStates(): TaskState[] {
    return Object.values(this.state.tasks);
  }

  openRuns(): [RunId, AssignmentId][] {
    return Object.entries(this.state.runs) as [RunId, AssignmentId][];
  }

  /** Follows a started child to its end; whatever that is, the run is closed once. */
  follow(runId: RunId, result: Promise<unknown>): void {
    result.then(
      (outcome) => this.post(() => this.#closeRun(runId, outcome as RunOutcome)),
      () => this.post(() => this.#closeRun(runId, null)),
    );
  }

  async #closeRun(runId: RunId, outcome: RunOutcome | null): Promise<void> {
    const { runs, tasks } = this.state;
    const assignmentId = runs[runId];
    delete runs[runId];
    const task = assignmentId && tasks[assignmentId];
    // A run that ended while its task waits is succeeded when the wait ends.
    if (task?.tag === "running" && task.runId === runId) await this.task(task.assignmentId, runEnded(outcome));
  }

  async commandRun(runId: RunId, kind: RunCommandSignal["kind"], cause: Cause): Promise<void> {
    const { runs } = this.state;
    if (runs[runId] === undefined) return;
    const command: RunCommandSignal = { kind, ...cause };
    await this.#signal(() => signalExternal("session.runCommand.v1", `run/${runId}`, command));
  }

  async fenceRun(runId: RunId, causeRef: Id): Promise<void> {
    await this.#signal(() => signalExternal("session.runFenced.v1", `run/${runId}`, { reason: "revoked", causeRef }));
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

  /** A task waits for a step: the step's workflow runs (this item may be its second waiter) and the task waits. */
  async openHumanStep(stepId: Id, assignmentId: AssignmentId): Promise<void> {
    if (this.#waitsFor(assignmentId, stepId)) return;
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
    if (!waits) return this.#withdraw(stepId, assignmentId);
    const early = this.state.earlyClosures.find((c) => c.assignmentId === assignmentId && c.outcome.stepId === stepId);
    if (early === undefined) return;
    this.state.earlyClosures = this.state.earlyClosures.filter((closed) => closed !== early);
    await this.closeHumanStep(early);
  }

  async closeHumanStep(closed: HumanStepClosedSignal): Promise<void> {
    const { assignmentId, outcome } = closed;
    const { tasks } = this.state;
    if (this.#waitsFor(assignmentId, outcome.stepId)) {
      await this.task(assignmentId, { type: outcome.variant === "done" ? "human_step_done" : "human_step_cancelled" });
    } else if (tasks[assignmentId]?.tag === "running") {
      this.state.earlyClosures.push(closed);
    }
  }

  #waitsFor(assignmentId: AssignmentId, stepId: Id): boolean {
    const { tasks } = this.state;
    const task = tasks[assignmentId];
    return task?.tag === "waiting_human_step" && task.stepId === stepId;
  }

  #withdraw(stepId: Id, assignmentId: AssignmentId): Promise<void> {
    return this.#signal(() => signalExternal("humanDesk.stepWithdrawn.v1", `hs/${stepId}`, { stepId, assignmentId }));
  }

  // Owner commands

  /** Reserves the key before anything is awaited, so Updates that share it share one execution and its answer. */
  async submit(command: OwnerCommand): Promise<OwnerCommandDisposition> {
    const { commands } = this.state;
    const key = command.commandKey;
    if (commands[key] === undefined) {
      commands[key] = { command, answer: null };
      this.post(async () => {
        commands[key] = { command, answer: await this.#execute(command) };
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
      return this.commandRun(command.runId, command.variant, cause);
    }
    switch (command.variant) {
      case "pause":
        return this.item({ type: "human_pause" }, cause);
      case "stop":
        state.runsStopped = true;
        for (const [runId] of this.openRuns()) await this.commandRun(runId, "stop", cause);
        return this.item({ type: "human_pause" }, cause);
      case "resume":
        if (state.runsStopped) for (const [runId] of this.openRuns()) await this.commandRun(runId, "resume", cause);
        state.runsStopped = false;
        return this.item({ type: "human_resume" }, cause);
      case "cancel": {
        const openTasks = this.taskStates().map((task) => task.assignmentId);
        return this.item({ type: "human_cancel", openTasks }, cause);
      }
      case "request_migration":
        state.migration = { target: { targetManifestRef: command.targetManifestRef, planRef: command.planRef } };
        return;
    }
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && /not ?found|already completed/i.test(error.message);
}
