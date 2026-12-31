import type { AllActivities } from "@acharapakha/factory-contracts/temporal";
import { CONTROL_QUEUE, hostQueue } from "@acharapakha/factory-contracts/temporal";
import {
  ActivityCancellationType,
  ActivityFailure,
  type ActivityOptions,
  ApplicationFailure,
  patched,
  TimeoutFailure,
} from "@temporalio/workflow";
import { type ActivityName, callActivity } from "./generated/calls.ts";
import { replacePreparation } from "./stop-patch.ts";

const finalErrors = [
  "invalid_request",
  "contract_violation",
  "attempt_superseded",
  "IDEMPOTENCY_CONFLICT",
  "invalid_transition",
  "stale_revision",
  "auth_isolation_unsupported",
  "AUTH_ISOLATION_UNSUPPORTED",
  "access_denied",
  "runtime_revoked",
  "MIGRATION_REQUIRED",
  "EMPTY_ACTIVE_BINDING",
];
const control: ActivityOptions = {
  taskQueue: CONTROL_QUEUE,
  startToCloseTimeout: "1m",
  retry: { initialInterval: "1s", maximumInterval: "1m", nonRetryableErrorTypes: finalErrors },
};
const write: ActivityOptions = { ...control, startToCloseTimeout: "30s" };
const boundedWrite: ActivityOptions = { ...write, scheduleToCloseTimeout: "1m" };
const HOST_SCHEDULE_TO_START = "60s";
function host(id: string, nonRetryableErrorTypes = finalErrors): ActivityOptions {
  return {
    taskQueue: hostQueue(id),
    scheduleToStartTimeout: HOST_SCHEDULE_TO_START,
    startToCloseTimeout: "10m",
    retry: { maximumAttempts: 5, nonRetryableErrorTypes },
  };
}
function execution(id: string): ActivityOptions {
  return {
    ...host(id),
    startToCloseTimeout: "2h",
    cancellationType: ActivityCancellationType.TRY_CANCEL,
    heartbeatTimeout: "30s",
    retry: { maximumAttempts: 1 },
  };
}
export function requireValid(condition: unknown): asserts condition {
  if (!condition) throw ApplicationFailure.nonRetryable("Invalid run data", "contract_violation");
}
export function failure(error: unknown) {
  return error instanceof ActivityFailure ? error.cause : error;
}

export function workerShutdown(error: unknown) {
  const cause = failure(error);
  return error instanceof ActivityFailure && cause instanceof ApplicationFailure && cause.type === "WorkerShutdown";
}

export function closed(value: object, ...keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

export function id(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/.test(value);
}

// The generated SDK shim erases the reply type. The registered activity validates both
// directions with implementActivity, including the correspondence between request and reply.
export function declaredCalls(count: () => void) {
  function activity<N extends ActivityName>(
    name: N,
    invoke: (input: Parameters<AllActivities[N]>[0]) => Promise<unknown>,
  ) {
    const call = (input: Parameters<AllActivities[N]>[0], retries = 0): Promise<unknown> => {
      count();
      // An agent turn can only be recovered under a new fence.
      if (name === "session.runTurn.v1" || !patched("retry-on-worker-shutdown")) return invoke(input);
      return invoke(input).catch((error: unknown) => {
        const cause = failure(error);
        const waitingForHost =
          name === "session.provision.v1" &&
          retries > 0 &&
          cause instanceof TimeoutFailure &&
          cause.timeoutType === "SCHEDULE_TO_START" &&
          replacePreparation();
        if ((workerShutdown(error) || waitingForHost) && retries < 5) return call(input, retries + 1);
        throw error;
      });
    };
    return call as (input: Parameters<AllActivities[N]>[0]) => ReturnType<AllActivities[N]>;
  }
  return {
    assess: activity("checkIn.assess.v1", (i) => callActivity("checkIn.assess.v1", control, i)),
    recordSummary: activity("context.recordSummary.v1", (i) =>
      callActivity("context.recordSummary.v1", boundedWrite, i),
    ),
    bindBatch: activity("messaging.bindBatch.v1", (i) => callActivity("messaging.bindBatch.v1", control, i)),
    present: activity("messaging.present.v1", (i) => callActivity("messaging.present.v1", control, i)),
    redirect: activity("messaging.redirect.v1", (i) => callActivity("messaging.redirect.v1", control, i)),
    resolveWait: activity("messaging.resolveWait.v1", (i) => callActivity("messaging.resolveWait.v1", control, i)),
    scanMailbox: activity("messaging.scanMailbox.v1", (i) => callActivity("messaging.scanMailbox.v1", control, i)),
    ingestJournal: activity("recovery.ingestJournal.v1", (i) => callActivity("recovery.ingestJournal.v1", control, i)),
    resolveRuntime: activity("releases.resolveRuntime.v1", (i) =>
      callActivity("releases.resolveRuntime.v1", control, i),
    ),
    admit: activity("scheduling.admit.v1", (i) => callActivity("scheduling.admit.v1", control, i)),
    chooseProfile: activity("scheduling.chooseProfile.v1", (i) =>
      callActivity("scheduling.chooseProfile.v1", control, i),
    ),
    release: activity("scheduling.release.v1", (i) => callActivity("scheduling.release.v1", control, i)),
    abandonTurn: activity("session.abandonTurn.v1", (i) => callActivity("session.abandonTurn.v1", write, i)),
    bindRunToken: activity("session.bindRunToken.v1", (i) => callActivity("session.bindRunToken.v1", write, i)),
    commitTurn: activity("session.commitTurn.v1", (i) => callActivity("session.commitTurn.v1", write, i)),
    fenceAttempt: activity("session.fenceAttempt.v1", (i) => callActivity("session.fenceAttempt.v1", write, i)),
    meterTurn: activity("session.meterTurn.v1", (i) =>
      callActivity("session.meterTurn.v1", { ...boundedWrite, retry: { ...write.retry, maximumAttempts: 3 } }, i),
    ),
    workerStatus: (hostId: string) =>
      activity("session.workerStatus.v1", (i) =>
        callActivity(
          "session.workerStatus.v1",
          { ...host(hostId), startToCloseTimeout: "15s", scheduleToCloseTimeout: "1m" },
          i,
        ),
      ),
    pollQuota: (hostId: string) =>
      activity("session.pollQuota.v1", (i) =>
        callActivity(
          "session.pollQuota.v1",
          {
            ...host(hostId),
            startToCloseTimeout: "40s",
            scheduleToCloseTimeout: "1m",
            retry: { maximumAttempts: 1 },
          },
          i,
        ),
      ),
    prepareCommit: activity("session.prepareCommit.v1", (i) => callActivity("session.prepareCommit.v1", write, i)),
    provision: (hostId: string) => {
      // Let the workflow see shutdown before a server retry can replace it with a queue timeout.
      const options = host(hostId, replacePreparation() ? [...finalErrors, "WorkerShutdown"] : finalErrors);
      return activity("session.provision.v1", (i) => callActivity("session.provision.v1", options, i));
    },
    readJournal: (hostId: string, remainingMs?: number) => {
      const options = host(hostId);
      if (remainingMs !== undefined) {
        options.scheduleToCloseTimeout = Math.min(60_000, remainingMs);
        options.cancellationType = ActivityCancellationType.TRY_CANCEL;
      }
      return activity("session.readJournal.v1", (i) => callActivity("session.readJournal.v1", options, i));
    },
    readTurn: activity("session.readTurn.v1", (i) => callActivity("session.readTurn.v1", control, i)),
    recordAssembly: activity("session.recordAssembly.v1", (i) => callActivity("session.recordAssembly.v1", write, i)),
    recordTransition: activity("session.recordTransition.v1", (i) =>
      callActivity("session.recordTransition.v1", write, i),
    ),
    reserveTurn: activity("session.reserveTurn.v1", (i) => callActivity("session.reserveTurn.v1", write, i)),
    runTurn: (hostId: string) =>
      activity("session.runTurn.v1", (i) => callActivity("session.runTurn.v1", execution(hostId), i)),
    teardown: (hostId: string) =>
      activity("session.teardown.v1", (i) => callActivity("session.teardown.v1", host(hostId), i)),
    snapshot: activity("settings.snapshot.v1", (i) => callActivity("settings.snapshot.v1", control, i)),
    observe: activity("usage.observe.v1", (i) => callActivity("usage.observe.v1", boundedWrite, i)),
    recordQuotaTurn: activity("usage.recordQuotaTurn.v1", (i) =>
      callActivity("usage.recordQuotaTurn.v1", boundedWrite, i),
    ),
    quotaState: activity("usage.quotaState.v1", (i) => callActivity("usage.quotaState.v1", control, i)),
  };
}
