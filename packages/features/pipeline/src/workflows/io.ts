// The declared calls with their contract types, each counted in `effectSeq`. The activity side validates every
// request and answer (`implementActivity`), so the one cast per call names a type that was checked there.

import { type AllActivities, hostQueue } from "@acharapakha/factory-contracts/temporal";
import { ActivityFailure, type ActivityOptions, ApplicationFailure } from "@temporalio/workflow";
import { type ActivityName, callActivity } from "./generated/calls.ts";

type Activity<N extends ActivityName> = AllActivities[N];

/** What a call answers about a revision that is gone; from the ship plan it means that there is no head to ship. */
export const NOTHING_TO_SHIP = "stale_revision";
/** The facts of the code host could not be read just now, and nothing was decided without them. */
export const HOST_UNREADABLE = "host_unreadable";
/** The change waits in the host's merge queue, which merges on its own. */
export const IN_MERGE_QUEUE = "in_merge_queue";
/** Why the broker denied a step: the target branch is no longer where the change began. */
export const BASE_MOVED = "base_moved";
/** Why the broker denied the first step: the approval was taken back, and nothing was sent. */
export const APPROVAL_WITHDRAWN = "approval_withdrawn";
/** What a step waits for: something was sent, and whoever approved it may no longer do so. */
export const APPROVAL_HELD = "approval_held";
/** The broker's other reasons. A denial without any was the code host's. */
export const ACCESS_WITHDRAWN = "access_withdrawn";
export const POLICY_CHANGED = "policy_changed";
export const APPROVAL_OUTDATED = "approval_outdated";
/** The item's release was withdrawn, and there is no other for it. */
export const RUNTIME_REVOKED = "runtime_revoked";
/** Answers that another attempt cannot change. */
const FINAL = [
  "invalid_request",
  "contract_violation",
  "IDEMPOTENCY_CONFLICT",
  "access_denied",
  "attempt_superseded",
  "project_required",
  "unroutable",
  NOTHING_TO_SHIP,
  HOST_UNREADABLE,
  RUNTIME_REVOKED,
  "MIGRATION_REQUIRED",
  "AUTH_ISOLATION_UNSUPPORTED",
  "EMPTY_ACTIVE_BINDING",
];
const CONTROL: ActivityOptions = {
  startToCloseTimeout: "1m",
  retry: { maximumInterval: "1m", nonRetryableErrorTypes: FINAL },
};
/**
 * An admission first brings the copy of the repository up to date: a clone and a fetch of at most ten minutes each. Its
 * heartbeat tells of a killed worker within a minute.
 */
const ADMISSION: ActivityOptions = { ...CONTROL, startToCloseTimeout: "30m", heartbeatTimeout: "1m" };
/**
 * The same work and then a merge. A code host that stays away for two hours ends it. An owner may wait for it, so a
 * killed worker is noticed sooner. No step of a join may keep the worker from its heartbeat for that long.
 */
const JOIN: ActivityOptions = { ...ADMISSION, heartbeatTimeout: "30s", scheduleToCloseTimeout: "2h" };
const RETURN_REVIEW: ActivityOptions = { ...CONTROL, scheduleToCloseTimeout: "10m" };
/** Time for two whole attempts and the wait between them. The second one can recover an answer that got lost. */
const RETURN_CI: ActivityOptions = {
  startToCloseTimeout: "90s",
  scheduleToCloseTimeout: "5m",
  retry: { ...CONTROL.retry, maximumAttempts: 2 },
};
/** The tracker may take two minutes. The item waits by itself before it asks again, and its status says so. */
const REFRESH_TICKET: ActivityOptions = { startToCloseTimeout: "3m", retry: { maximumAttempts: 1 } };
/**
 * What a step needs once it may be sent: a few tries, then the item goes on without an answer. A try repeats the same
 * request, so a dispatch keeps its attempt ID and the broker gives the answer it recorded instead of sending again.
 */
const STEP: ActivityOptions = { startToCloseTimeout: "1m", retry: { ...CONTROL.retry, maximumAttempts: 5 } };
/**
 * A lost answer to a dispatch can hide a merge that is done, so the same attempt is asked about for about two hours of
 * failures. The broker then says that it may have been sent, and a probe looks.
 */
const DISPATCH: ActivityOptions = {
  ...STEP,
  heartbeatTimeout: "30s",
  retry: { ...CONTROL.retry, maximumAttempts: 125 },
};
// Include time in the queue so that an unanswered poll cannot hold the item open indefinitely.
const VERIFY_MAIN: ActivityOptions = { ...STEP, scheduleToCloseTimeout: "1m" };
/** A merge that is done must be recorded, so an outage is waited out, though not for ever. */
const ACCEPTANCE: ActivityOptions = { ...CONTROL, scheduleToCloseTimeout: "1 day" };

/** What the owner said must be known, so an outage is waited out as long as the relay keeps a signal. */
const ANSWER: ActivityOptions = { ...CONTROL, scheduleToCloseTimeout: "1 day" };

/** The call's answer, or null when it failed for good and the caller has a safe way on without it. */
export async function orNull<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ActivityFailure) return null;
    throw error;
  }
}

/** The declared failure that ended a call for good, `unanswered`, or null for an error that is no call's. */
export function failureOf(error: unknown): string | null {
  if (!(error instanceof ActivityFailure)) return null;
  const { cause } = error;
  const type = cause instanceof ApplicationFailure ? cause.type : null;
  return type && FINAL.includes(type) ? type : "unanswered";
}

/** The call's answer, or what ended it for good: a declared failure, or `unanswered`. */
export async function orFailure<T>(
  call: Promise<T>,
): Promise<{ readonly answer: T } | { readonly failure: string; readonly detail?: unknown }> {
  try {
    return { answer: await call };
  } catch (error) {
    const failure = failureOf(error);
    if (failure === null) throw error;
    if (
      failure === "invalid_request" &&
      error instanceof ActivityFailure &&
      error.cause instanceof ApplicationFailure
    ) {
      const { details } = error.cause;
      if (details?.length === 1) return { failure, detail: details[0] };
    }
    return { failure };
  }
}

/** `count` counts a call and returns its place in the workflow's sequence. */
export function declaredCalls(workflowId: string, count: () => number) {
  const counted = <F extends (input: never) => Promise<unknown>>(call: F): F =>
    ((input: never) => {
      count();
      return call(input);
    }) as F;
  /** A call stored under the workflow and its place in the sequence, so its retries read the first answer. */
  const sequenced =
    <I extends { readonly workflowId: string; readonly effectSeq: number }, O>(call: (input: I) => Promise<O>) =>
    (input: Omit<I, "workflowId" | "effectSeq">): Promise<O> =>
      call({ ...input, workflowId, effectSeq: count() } as I);
  return {
    dismissAdmission: counted(((i) =>
      callActivity("intake.dismissAdmission.v1", CONTROL, i)) as Activity<"intake.dismissAdmission.v1">),
    prepareAdmission: counted(((i) =>
      callActivity("intake.prepareAdmission.v1", ADMISSION, i)) as Activity<"intake.prepareAdmission.v1">),
    refreshTicket: sequenced(((i) =>
      callActivity("intake.refreshTicket.v1", REFRESH_TICKET, i)) as Activity<"intake.refreshTicket.v1">),
    assessCheckIn: counted(((i) => callActivity("checkIn.assess.v1", CONTROL, i)) as Activity<"checkIn.assess.v1">),
    resolveManifest: counted(((i) =>
      callActivity("releases.resolveItemManifest.v1", CONTROL, i)) as Activity<"releases.resolveItemManifest.v1">),
    resolveRuntime: sequenced(((i) =>
      callActivity("releases.resolveRuntime.v1", CONTROL, i)) as Activity<"releases.resolveRuntime.v1">),
    checkMigration: sequenced(((i) =>
      callActivity("releases.checkMigration.v1", CONTROL, i)) as Activity<"releases.checkMigration.v1">),
    snapshotSettings: counted(((i) =>
      callActivity("settings.snapshot.v1", CONTROL, i)) as Activity<"settings.snapshot.v1">),
    readRound: counted(((i) =>
      callActivity(
        "pipeline.readRound.v1",
        { ...CONTROL, retry: { maximumAttempts: 1 } },
        i,
      )) as Activity<"pipeline.readRound.v1">),
    recordTransition: sequenced(((i) =>
      callActivity(
        "pipeline.recordTransition.v1",
        i.enteredStage && i.reasonRef ? { ...CONTROL, startToCloseTimeout: "30m" } : CONTROL,
        i,
      )) as Activity<"pipeline.recordTransition.v1">),
    takeTurn: counted(((i) => callActivity("pipeline.takeTurn.v1", CONTROL, i)) as Activity<"pipeline.takeTurn.v1">),
    startWait: counted(((i) => callActivity("pipeline.startWait.v1", CONTROL, i)) as Activity<"pipeline.startWait.v1">),
    endWait: counted(((i) => callActivity("pipeline.endWait.v1", CONTROL, i)) as Activity<"pipeline.endWait.v1">),
    releaseLeases: counted(((i) => callActivity("lease.release.v1", CONTROL, i)) as Activity<"lease.release.v1">),
    requestHumanStep: counted(((i) =>
      callActivity("humanDesk.requestStep.v1", CONTROL, i)) as Activity<"humanDesk.requestStep.v1">),
    planPublication: counted(((i) =>
      callActivity("gate.planPublication.v1", CONTROL, i)) as Activity<"gate.planPublication.v1">),
    planShip: counted(((i) => callActivity("gate.planShip.v1", CONTROL, i)) as Activity<"gate.planShip.v1">),
    joinBase: counted(((i) => callActivity("gate.joinBase.v1", JOIN, i)) as Activity<"gate.joinBase.v1">),
    returnCi: counted(((i) => callActivity("gate.returnCi.v1", RETURN_CI, i)) as Activity<"gate.returnCi.v1">),
    returnReview: counted(((i) =>
      callActivity("gate.returnReview.v1", RETURN_REVIEW, i)) as Activity<"gate.returnReview.v1">),
    proposeEffect: counted(((i) => callActivity("effect.propose.v1", CONTROL, i)) as Activity<"effect.propose.v1">),
    dispatchStep: counted(((i) => callActivity("effect.dispatch.v1", DISPATCH, i)) as Activity<"effect.dispatch.v1">),
    settleRound: counted(((i) => callActivity("effect.settleRound.v1", STEP, i)) as Activity<"effect.settleRound.v1">),
    probeStep: counted(((i) => callActivity("effect.probe.v1", STEP, i)) as Activity<"effect.probe.v1">),
    reconcileStep: counted(((i) => callActivity("effect.reconcile.v1", STEP, i)) as Activity<"effect.reconcile.v1">),
    reproduce: counted(((i) =>
      callActivity(
        "session.reproduce.v1",
        {
          taskQueue: hostQueue(i.hostId),
          // The host waits up to ten minutes of it for a place beside the sessions.
          scheduleToCloseTimeout: "15m",
          heartbeatTimeout: "30s",
          retry: { maximumAttempts: 1 },
        },
        i,
      )) as Activity<"session.reproduce.v1">),
    advanceDelegation: counted(((i) =>
      callActivity("pipeline.advanceDelegation.v1", CONTROL, i)) as Activity<"pipeline.advanceDelegation.v1">),
    assessStage: counted(((i) =>
      callActivity("pipeline.assessStage.v1", CONTROL, i)) as Activity<"pipeline.assessStage.v1">),
    assessGate: counted(((i) => callActivity("gate.assess.v1", CONTROL, i)) as Activity<"gate.assess.v1">),
    readAnswer: counted(((i) =>
      callActivity("approval.readAnswer.v1", ANSWER, i)) as Activity<"approval.readAnswer.v1">),
    requestApproval: counted(((i) =>
      callActivity("approval.request.v1", CONTROL, i)) as Activity<"approval.request.v1">),
    startRepair: counted(((i) =>
      callActivity("intake.startRepair.v1", RETURN_CI, i)) as Activity<"intake.startRepair.v1">),
    verifyRepair: counted(((i) =>
      callActivity("gate.verifyRepair.v1", VERIFY_MAIN, i)) as Activity<"gate.verifyRepair.v1">),
    verifyMain: counted(((i) => callActivity("gate.verifyMain.v1", VERIFY_MAIN, i)) as Activity<"gate.verifyMain.v1">),
    outsideReview: counted(((i) =>
      callActivity("gate.outsideReview.v1", VERIFY_MAIN, i)) as Activity<"gate.outsideReview.v1">),
    recordAccepted: counted(((i) =>
      callActivity("gate.recordAccepted.v1", ACCEPTANCE, i)) as Activity<"gate.recordAccepted.v1">),
  };
}
