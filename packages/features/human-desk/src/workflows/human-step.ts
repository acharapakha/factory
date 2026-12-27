import type {
  Digest,
  ExternalObservation,
  HumanReportRef,
  HumanStepStart,
  StepNotificationRequest,
  VerifiedHumanOutcome,
} from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type HumanStepEvent,
  type HumanStepState,
  nextCheck,
  openStep,
  reminderDue,
  stepTransition,
} from "@acharapakha/factory-domain/handover";
import { ApplicationFailure, condition, setHandler, workflowInfo } from "@temporalio/workflow";
import { continueAsNew, receiveSignal } from "./generated/calls.ts";
import * as inputs from "./inputs.ts";
import * as io from "./io.ts";

type Job = inputs.Signal | { observation: ExternalObservation; from: HumanStepState["tag"] };
type CancelReason = Extract<VerifiedHumanOutcome, { variant: "cancelled" }>["reason"];

interface State {
  schedule: Awaited<ReturnType<typeof io.open>>;
  machine: HumanStepState;
  effectSeq: number;
  noticeSeq: number;
  observationSeq: number;
  evidenceCount: number;
  reportSeq: number;
  nextReminderAt: number | null;
  nextCheckAt: number;
  checkIndex: number;
  delayedNoticeSent: boolean;
  lastFailedDigest: Digest | undefined;
}

function inbox(start: HumanStepStart) {
  const queue: Job[] = [];
  setHandler(receiveSignal("humanDesk.reportReceived.v1"), (...args) => {
    if (inputs.scoped(start, args) && inputs.report(args[0])) queue.push(args[0]);
  });
  setHandler(receiveSignal("humanDesk.stepCancelled.v1"), (...args) => {
    if (inputs.scoped(start, args) && inputs.decline(args[0])) queue.push(args[0]);
  });
  setHandler(receiveSignal("humanDesk.stepWithdrawn.v1"), (...args) => {
    if (inputs.scoped(start, args) && inputs.withdrawal(args[0])) queue.push(args[0]);
  });
  return queue;
}

async function prepare(start: HumanStepStart): Promise<State> {
  const schedule = await io.open(start);
  return {
    schedule,
    machine: openStep(schedule),
    effectSeq: 0,
    noticeSeq: 0,
    observationSeq: 0,
    evidenceCount: 0,
    reportSeq: 0,
    nextReminderAt: null,
    nextCheckAt: 0,
    checkIndex: 0,
    delayedNoticeSent: false,
    lastFailedDigest: undefined,
  };
}

function now(): Instant {
  return Date.now() as Instant;
}

function invalidTransition(): never {
  throw ApplicationFailure.nonRetryable("Invalid human step transition", "invalid_transition");
}

export function HumanStepWorkflow(start: HumanStepStart): Promise<VerifiedHumanOutcome>;
export async function HumanStepWorkflow(
  start: HumanStepStart,
  ...continuation: [resume?: State]
): Promise<VerifiedHumanOutcome> {
  const info = workflowInfo();
  const [resume] = continuation;
  if (
    !inputs.validStart(start) ||
    info.workflowId !== `hs/${start.stepId}` ||
    (continuation.length !== 0 &&
      (continuation.length !== 1 || !info.continuedFromExecutionRunId || resume?.schedule?.stepId !== start.stepId))
  ) {
    throw ApplicationFailure.nonRetryable("Invalid human step start", "invalid_request");
  }
  const { stepId } = start;
  const queue = inbox(start);
  const state = resume ?? (await prepare(start));

  function notify(notice: StepNotificationRequest["notice"], observation?: ExternalObservation) {
    return io.notify({ ...start, notice, noticeSeq: ++state.noticeSeq, ...(observation && { observation }) });
  }

  function move(event: HumanStepEvent) {
    const result = stepTransition(state.machine, event);
    if (!result.ok) return invalidTransition();
    state.machine = result.value.state;
    const effect = result.value.effects[0];
    if (!effect) return invalidTransition();
    if (state.machine.tag === "with_human") {
      const { step, remindFrom, reminderIndex } = state.machine;
      const delay = step.remindAfterMs[reminderIndex];
      if (delay === undefined) return invalidTransition();
      state.nextReminderAt = remindFrom + delay;
    } else state.nextReminderAt = null;
    return effect.kind;
  }

  async function handOver(observation: ExternalObservation) {
    const type = state.machine.tag === "preparing" ? "handed_over" : "verify_not_ok";
    const effect = move({ type, at: now() });
    state.nextCheckAt = now() + state.schedule.reconcileIntervalMs;
    state.lastFailedDigest = observation.variant === "unmet" ? observation.digest : undefined;
    if (effect === "send_instructions") return notify("instructions", observation);
    if (effect === "send_diagnosis")
      return notify(observation.variant === "unavailable" ? "verification_delayed" : "diagnosis", observation);
    return invalidTransition();
  }

  function beginVerification(type: "verify_started" | "external_observed") {
    if (move({ type }) !== "verify") invalidTransition();
    state.checkIndex = 0;
    state.delayedNoticeSent = false;
    state.nextCheckAt = now();
  }

  async function report(signal: HumanReportRef) {
    const { projectId, reportId, outcome } = signal;
    const result = stepTransition(state.machine, { type: "report_received", report: { outcome } });
    if (!result.ok && result.error.rejected !== "report_while_checking") return invalidTransition();
    const disposition = result.ok ? "accepted" : "report_while_checking";
    const receipt = await io.judge({ projectId, stepId, reportId, disposition });
    if (receipt.reportSeq <= state.reportSeq) return;
    if (receipt.reportSeq !== state.reportSeq + 1 || receipt.disposition !== disposition) io.invalidReply();
    state.reportSeq = receipt.reportSeq;
    if (result.ok) {
      state.machine = result.value.state;
      beginVerification("verify_started");
    }
  }

  // The domain also validates diagnosis targets. Check every observation before handing it
  // to a notice, even when the machine won't enter verification.
  function check(observation: ExternalObservation) {
    const { recheckAfterMs, reconcileIntervalMs } = state.schedule;
    const verifying = state.machine.tag === "verifying";
    try {
      return nextCheck({
        stepId,
        observation,
        recheckAfterMs,
        reconcileIntervalMs,
        checkIndex: verifying ? state.checkIndex : 0,
        delayedNoticeSent: verifying && state.delayedNoticeSent,
      });
    } catch (error) {
      if (error instanceof RangeError) return io.invalidReply();
      throw error;
    }
  }

  async function observed({ from, observation }: Extract<Job, { observation: ExternalObservation }>) {
    // A report received during a poll starts its own check. The earlier poll remains evidence.
    if (from !== state.machine.tag) return;
    const decision = check(observation);
    if (from === "preparing" && observation.variant !== "met") return handOver(observation);
    if (
      from === "with_human" &&
      observation.variant !== "met" &&
      !(observation.variant === "unmet" && observation.digest !== state.lastFailedDigest)
    ) {
      state.nextCheckAt = now() + state.schedule.reconcileIntervalMs;
      return;
    }
    if (from !== "verifying") beginVerification("external_observed");
    switch (decision.action) {
      case "verify_ok":
        if (move({ type: "verify_ok", observationRef: decision.observationRef }) !== "send_outcome")
          invalidTransition();
        return;
      case "verify_not_ok":
        return handOver(observation);
      case "recheck":
        state.checkIndex = decision.checkIndex;
        state.delayedNoticeSent = decision.delayedNoticeSent;
        state.nextCheckAt = now() + decision.delayMs;
        // After the short retries, keep polling with reminders and accept another report.
        if (decision.sendDelayedNotice) return handOver(observation);
    }
  }

  async function close(outcome: VerifiedHumanOutcome) {
    await io.record({ ...start, workflowId: `hs/${stepId}`, effectSeq: ++state.effectSeq, outcome });
    await notify("outcome");
    return outcome;
  }

  function cancel(reason: CancelReason) {
    if (move({ type: "cancel" }) !== "send_outcome") return invalidTransition();
    return close({ variant: "cancelled", stepId, reason });
  }

  for (;;) {
    const { machine, nextCheckAt, nextReminderAt } = state;
    if (machine.tag === "done") {
      return close({
        variant: "done",
        stepId,
        verificationEvidenceRef: machine.observationRef,
        observationHistory: { lastSeq: state.observationSeq, count: state.evidenceCount },
        reportHistory: { lastSeq: state.reportSeq, count: state.reportSeq },
      });
    }
    // Reports need the entry observation first. Declines and withdrawals can already cancel preparation.
    const index = machine.tag === "preparing" ? queue.findIndex((job) => !("reportId" in job)) : 0;
    const job = index < 0 ? undefined : queue.splice(index, 1)[0];
    if (job) {
      if ("observation" in job) await observed(job);
      else if ("reportId" in job) await report(job);
      else if ("reason" in job) return cancel(job.reason);
      else if ((await io.withdraw(job)) === "no_waiters") return cancel("item_cancelled");
      continue;
    }

    // Handlers only append synchronously. All activities have settled and no timer is outstanding.
    if ((machine.tag === "with_human" || machine.tag === "verifying") && workflowInfo().continueAsNewSuggested) {
      return continueAsNew(start, state);
    }
    const at = now();
    const deadline = Math.min(nextCheckAt, nextReminderAt ?? nextCheckAt);
    if (deadline > at) {
      if (machine.tag !== "with_human" && machine.tag !== "verifying") return invalidTransition();
      await io.progress({
        ...start,
        workflowId: `hs/${stepId}`,
        effectSeq: ++state.effectSeq,
        state: machine.tag,
        nextCheckAt: new Date(nextCheckAt).toISOString(),
        ...(nextReminderAt !== null && { nextReminderAt: new Date(nextReminderAt).toISOString() }),
      });
      const remaining = deadline - now();
      if (remaining > 0) await condition(() => queue.length > 0, remaining);
    } else if (nextCheckAt <= at) {
      if (machine.tag === "verifying" && state.checkIndex > 0 && move({ type: "recheck_due" }) !== "verify")
        invalidTransition();
      const observation = await io.observe({ ...start, observationSeq: ++state.observationSeq });
      if (observation.variant !== "unavailable") state.evidenceCount++;
      queue.push({ observation, from: machine.tag });
    } else {
      if (!reminderDue(machine, at) || move({ type: "reminder_due", at }) !== "send_reminder") invalidTransition();
      await notify("reminder");
    }
  }
}
