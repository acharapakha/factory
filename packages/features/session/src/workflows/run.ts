import type * as wire from "@acharapakha/factory-contracts";
import { type AllSignals, MAX_REPORTED_QUOTA_WAIT_MS } from "@acharapakha/factory-contracts/temporal";
import * as runs from "@acharapakha/factory-domain/runs";
import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  condition,
  defineQuery,
  isCancellation,
  log,
  patched,
  proxySinks,
  setHandler,
  sleep,
  TimeoutFailure,
  uuid4,
  workflowInfo,
} from "@temporalio/workflow";
import { boundary, handlers, initial, type LegacyPending, type Pending } from "./boundary.ts";
import { continueAsNew, signalExternal } from "./generated/calls.ts";
import { closed, declaredCalls, failure, id, requireValid } from "./io.ts";
import { accountOf, quotaActivities, sameAccount } from "./quota.ts";
import { type Completion, Turn } from "./turn.ts";

const PROVE_CLEANUP = "prove-host-cleanup";
const ACCOUNT_QUOTA = "account-quota";
const METER_TURN = "meter-turn";
const REPORTED_QUOTA_RESET = "reported-quota-reset";
const MAX_QUOTA_RETRIES = 3;
const PROFILE_WAITS = "finite-profile-waits";
const MAX_STALE_RETRIES = 3;

type RunStep =
  { kind: "slot"; requestId: wire.Id } | { kind: "preparation" } | { kind: "run_turn"; logicalTurnSeq: number };
export type RunInterval = Pick<wire.RunStart, "projectId" | "itemId" | "traversalId"> &
  RunStep & { fence: wire.Fence; startMs: number; endMs: number };
export type RunTimingSinks = { timing: { run(interval: RunInterval): void } };
const { timing } = proxySinks<RunTimingSinks>();

type Selected = Extract<wire.ProfileChoice, { variant: "selected" }>;
type Resolved = Extract<wire.RuntimeResolution, { variant: "resolved" }>;
type HandedTurn = { logicalTurn: wire.LogicalTurn; attemptId: wire.AttemptId; hostId: string };
/**
 * `stopped`: a stop, a cancel or a fence ended the turn, so the host told of nothing that it saw, and only its journal
 * can. A turn that was lost before any of them came isn't stopped.
 */
type UnreadTurn = HandedTurn & { stopped: boolean; outageReported?: boolean; outageFence?: wire.Fence };
type Session = {
  hostId: string;
  receipt: wire.AssemblyReceipt;
  native: boolean;
  pollable?: boolean;
  fence: wire.Fence;
  profile: Selected;
};
type Blocked =
  | Extract<wire.ProfileChoice, { variant: "binding_exhausted" }>
  | (Extract<wire.SlotDisposition, { variant: "binding_exhausted" }> & {
      provider: string;
      reportedReset?: boolean;
      pollable?: boolean;
    });
interface ProfileWait {
  blocked: Blocked;
  retryAt: number;
  deadline: number;
  misses: number;
}
interface QuotaWait {
  waitId: string;
  since: number;
}
const QUOTA: readonly string[] = ["rate_limited", "quota_exhausted", "quota_contradictory"];
/** One of the profiles is held back by its quota. A provider that is down is another matter. */
const byQuota = (blocked: Blocked) =>
  "skipped" in blocked
    ? blocked.skipped.some(({ reason }) => QUOTA.includes(reason))
    : blocked.reason !== "provider_down";
interface Continued {
  effectSeq: number;
  pending: Pending | LegacyPending;
  settings: wire.SettingsSnapshotResult;
  session?: Session;
  restartHost?: string;
  /** The account chosen for a role, when a restart leaves no session to name it. */
  profile?: Selected;
  wait?: ProfileWait;
  /** The item knows of this wait. */
  quotaWait?: QuotaWait;
  fenceState?: runs.RunFenceState;
  quotaRetries?: number;
  /** `RunStart.askUntil`, once a wait for quota has moved it. */
  askUntil?: string;
  /** The turns so far whose end no journal tells. Without the list nobody knows whether there are any. */
  unread?: readonly UnreadTurn[];
}
type Cause = Pick<wire.RunTransitionRequest, "commandKey" | "causeRef" | "causation">;

/** The host found a value in an output that none may contain. The agent has it, so no other try is allowed. */
const PROTECTED_VALUE = "protected_value_shown";
const UNKNOWN_FRAME = "unknown_frame";
/** The agent's program is not what the factory can work with. The detail says what was seen. */
const PROGRAM_MISMATCH = "program_mismatch";
/** How long the run waits for what the host wrote down about a turn, before it gives the turn or its fence up. */
const JOURNAL_READ_MS = 2 * 60_000;
/** How long a run may take to come to its end by itself, once it has to. */
const END_MS = 5 * 60_000;
const ISOLATE_SUMMARY = "isolate-run-summary";
/** Then every run, however it ended, has this long to store its fence, to clear up, and to leave its records. */
const FENCE_MS = 3 * 60_000;
const CLEAR_MS = 2 * 60_000;
const RECORDS_MS = 10 * 60_000;
const SUMMARY_MS = 60_000;
/** How long a recovery waits for the journal host to answer. */
const RECOVERY_READ_MS = 5 * 60_000;
/** How long a recovery waits for the rest of a journal before the run ends. */
const INGESTION_WAIT_MS = 5 * 60_000;

export async function RunWorkflow(start: wire.RunStart, carried?: Continued): Promise<wire.RunOutcome> {
  requireValid(
    start?.stageRuntime &&
      closed(
        start,
        "projectId",
        "itemId",
        "assignmentId",
        "runId",
        "traversalId",
        "role",
        "provider",
        "profileId",
        "roleMode",
        "purpose",
        "askUntil",
        "quotaWaitExtends",
        "predecessor",
        "delegation",
        "stageRuntime",
      ) &&
      closed(
        start.stageRuntime,
        "projectId",
        "itemId",
        "traversalId",
        "itemManifestRef",
        "runtimeManifestRef",
        "selectionRevision",
        "settingsSnapshotRef",
        "compatibilityEvidenceRef",
      ),
  );
  const runtime = start.stageRuntime;
  requireValid(
    [
      start.projectId,
      start.assignmentId,
      start.itemId,
      start.runId,
      start.traversalId,
      runtime.itemManifestRef,
      runtime.runtimeManifestRef,
      runtime.settingsSnapshotRef,
      runtime.compatibilityEvidenceRef,
    ].every(id) &&
      runtime.itemId === start.itemId &&
      runtime.traversalId === start.traversalId &&
      Number.isSafeInteger(runtime.selectionRevision) &&
      runtime.selectionRevision >= 0 &&
      (start.role === undefined
        ? id(start.profileId) && typeof start.provider === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(start.provider)
        : start.provider === undefined &&
          start.profileId === undefined &&
          typeof start.role === "string" &&
          /^[a-z][a-z0-9_-]{0,63}$/.test(start.role)) &&
      ["default", "code", "web"].includes(start.roleMode) &&
      ["standard", "released_question", "check_in_validator"].includes(start.purpose) &&
      (start.askUntil === undefined || runs.parseWireInstant(start.askUntil) !== null) &&
      (start.quotaWaitExtends === undefined || start.quotaWaitExtends === true) &&
      (start.predecessor === undefined ||
        (start.predecessor &&
          closed(start.predecessor, "runId", "reason") &&
          id(start.predecessor.runId) &&
          ["redirect", "failover", "revoke", "resume"].includes(start.predecessor.reason))) &&
      (start.delegation === undefined ||
        (start.delegation &&
          start.purpose === "standard" &&
          id(start.delegation.parentRunId) &&
          start.delegation.parentRunId !== start.runId &&
          (start.delegation.variant === "helper"
            ? closed(start.delegation, "variant", "parentRunId", "partIndex") &&
              Number.isSafeInteger(start.delegation.partIndex) &&
              start.delegation.partIndex >= 0 &&
              start.delegation.partIndex <= 63
            : (start.delegation.variant === "closing" || start.delegation.variant === "alone") &&
              closed(start.delegation, "variant", "parentRunId")))),
  );
  const { projectId, itemId, traversalId, assignmentId, runId, stageRuntime } = start;
  const workflowId = `run/${runId}`;
  const info = workflowInfo();
  requireValid(
    info.workflowId === workflowId &&
      !!info.continuedFromExecutionRunId === !!carried &&
      stageRuntime.projectId === projectId &&
      start.predecessor?.runId !== runId,
  );
  const base = { projectId, runId };
  const scope = { projectId, itemId, traversalId, assignmentId };
  let wait = carried?.wait;
  let quotaWait = carried?.quotaWait;
  let state: runs.RunState = wait
    ? { runId, tag: "suspended", provisioned: false }
    : { runId, tag: carried ? "idle" : "requested" };
  // The workflow clock reconstructs the start on replay. A single sink call carries both ends.
  function time(fence: wire.Fence, step: RunStep) {
    const startMs = Date.now();
    return () => timing.run({ projectId, itemId, traversalId, fence, ...step, startMs, endMs: Date.now() });
  }
  let effectSeq = carried?.effectSeq ?? 0;
  const count = () => ++effectSeq;
  const pending = initial(start, carried?.pending);
  const io = declaredCalls(count);
  let askUntil = carried?.askUntil ?? start.askUntil;
  const boundaryIO = boundary(start, pending, io, count, () => askUntil);
  let settings = carried?.settings;
  let session = carried?.session;
  let cleanupFailed = false;
  let restartHost = carried?.restartHost;
  // A stop tears down the session. A resume must still ask for its exact profile.
  let chosen = session?.profile ?? carried?.profile;
  let pollable = session?.pollable ?? false;
  // A turn can be reported by the host, read back from its journal and settled by a stored checkpoint.
  let reportedTurn: number | undefined;
  let fenceState: runs.RunFenceState | undefined =
    carried?.fenceState ?? (session && { tag: "live", fence: session.fence });
  let slot: wire.SlotRelease | undefined;
  let turn: Turn | undefined;
  let commits = 0,
    recoveries = 0;
  // Only a task with several profiles names a role. Exact starts keep their original history.
  const switching = start.role !== undefined;
  /** A turn may have reached the agent and nothing was committed since, even on a different run. */
  let unfinished = switching && start.predecessor?.reason === "failover" && !carried?.session;
  /** Why the run fails, when its outcome has no word for it. */
  let told: ApplicationFailure | undefined;
  /** The turn that a host was asked to run and that nobody has the end of yet. */
  let handed: UnreadTurn | undefined;
  /** No journal says how these turns ended, so each may have shown a protected value. */
  let unread = carried?.unread ?? [];
  const unknown = carried !== undefined && carried.unread === undefined;
  /** No attempt of the run can write any more. */
  let fenced = !carried;
  let cancelled = false;
  /** The owner or the item can cancel just this run and need the slot again in the same stage. */
  let cancelledAlone = false;
  function noteCancel() {
    for (const c of pending.commands) {
      if (!("kind" in c) || c.kind !== "cancel") continue;
      cancelled = true;
      cancelledAlone ||=
        c.commandKey !== undefined ||
        c.causeRef === "helper_time_over" ||
        (c.causeRef === "unfinishable" && start.delegation?.variant === "helper");
    }
  }
  // A sealed result or a racing checkpoint can still settle a refusal.
  let leavingProvider = false;
  function leaveProvider() {
    if (patched("bound-provider-refusal")) leavingProvider = true;
  }
  let resultRef: string | undefined;
  let publishedPlan = false;
  let approvalPending = false;
  /** A cancel holds for good. A fence can replace it while the run is stopping, so it is kept until the run is stopped. */
  let cancel: Cause | undefined;
  let successorRunId: wire.RunId | undefined;
  let polling: Blocked | undefined = wait?.blocked;
  let suspensions = 0;
  let quotaRetries = carried?.quotaRetries ?? 0;
  let misses = 0;
  let slotHeldBy: readonly wire.RunId[] = [];
  setHandler(defineQuery<readonly wire.RunId[]>("slotHeldBy"), () => slotHeldBy);
  let execution: CancellationScope | undefined;
  /** The attempt asked for last, also when no answer came. */
  let lastAttemptId = carried?.fenceState?.fence.attemptId;
  const offer = () => pending.due[0]?.offer;
  const enqueue = handlers(
    start,
    pending,
    () => state,
    () => {
      noteCancel();
      execution?.cancel();
    },
  );
  CancellationScope.current().cancelRequested.catch(() => enqueue({ projectId, kind: "cancel", causeRef: runId }));
  const interrupted = () =>
    pending.commands.some((c) => !("successorRunId" in c) && (!("kind" in c) || c.kind !== "resume"));
  const quota = quotaActivities(io, projectId, interrupted);
  const wake = () => pending.commands.length > 0 || pending.dirty;
  async function snapshot(applyPoint: "next_session" | "next_turn") {
    pending.dirty = false;
    const value = await io.snapshot({
      scope: { ...scope, runId, ...(session ? { sessionId: session.receipt.sessionId } : {}) },
      applyPoint,
      ...(settings ? { expectedSnapshotRef: settings.snapshotRef } : {}),
    });
    requireValid(value.effectiveScope.projectId === projectId && value.snapshotRef.projectId === projectId);
    settings = value;
  }
  async function bump(event: runs.RunFenceEvent) {
    // Control answers for a turn's journal only while the run has a live attempt.
    if (event.type !== "fence_new_attempt") await account(true);
    const expected = fenceState && runs.runFenceTransition(fenceState, event);
    if (expected) requireValid(expected.ok);
    fenced = false;
    const request = { ...base, requestId: uuid4() };
    const next = await io.fenceAttempt(
      event.type === "fence_new_attempt"
        ? { ...request, variant: "new_attempt", attemptId: event.attemptId }
        : event.type === "fence_revoke"
          ? { ...request, variant: "fence", fenceReason: event.reason }
          : { ...request, variant: event.type === "successor_created" ? "successor" : "stop" },
    );
    // Control may have advanced the generation before delivering an external fence.
    requireValid(
      next.runId === runId &&
        (event.type === "fence_new_attempt"
          ? next.attemptId === event.attemptId && next.attemptId !== fenceState?.fence.attemptId
          : next.attemptId === fenceState?.fence.attemptId ||
            (next.attemptId === lastAttemptId && patched("release-as-latest-attempt"))),
    );
    requireValid(!expected || next.generation >= expected.value.state.fence.generation);
    // A replacement inherits the grant. Keep its original number, but release as the new attempt.
    if (event.type === "fence_new_attempt" && slot?.reservationIds) slot = { ...slot, fence: next };
    fenceState = { tag: expected?.value.state.tag ?? "live", fence: next };
    fenced = event.type !== "fence_new_attempt";
    return next;
  }
  function isAttemptId(value: string): value is wire.AttemptId {
    return id(value);
  }
  function attempt() {
    const attemptId = uuid4();
    requireValid(isAttemptId(attemptId));
    lastAttemptId = attemptId;
    return bump({ type: "fence_new_attempt", attemptId });
  }
  async function release(reason: NonNullable<wire.SlotRelease["reason"]>) {
    if (!slot) return;
    let disposition = await io.release({ ...slot, reason });
    // A new attempt can be stored although its answer was lost. The grant is then its own, and nobody else gives it back.
    if (disposition.variant === "stale_generation" && lastAttemptId && patched("release-as-latest-attempt"))
      disposition = await io.release({
        ...slot,
        fence: { runId, attemptId: lastAttemptId, generation: disposition.currentGeneration },
        reason,
      });
    if (switching || publishedPlan || start.delegation?.variant === "helper")
      requireValid(disposition.variant !== "stale_generation");
    slot = undefined;
  }
  async function teardown(bestEffort = false) {
    if (!session) return;
    const {
      hostId,
      fence,
      receipt: { sessionId },
    } = session;
    for (let attempt = 1; ; attempt++) {
      try {
        const removed = await io.teardown(hostId)({ ...base, assignmentId, fence, sessionId });
        requireValid(removed.sessionId === sessionId);
        break;
      } catch (error) {
        if (!(error instanceof ActivityFailure)) throw error;
        log.warn("Session teardown failed", { runId, hostId, sessionId, attempt });
        if (!patched(PROVE_CLEANUP)) {
          if (bestEffort) break;
          throw error;
        }
        // The host reports a failed cleanup as a final activity failure. A new call retries its saved plan.
        const cause = failure(error);
        if (attempt >= 3 || !(cause instanceof ApplicationFailure && cause.type === "cleanup_failed")) throw error;
        await sleep(attempt * 5_000);
      }
    }
    session = undefined;
  }
  async function clearSession(bestEffort: boolean, closing = false) {
    if (cleanupFailed) return false;
    const removed = await within(CLEAR_MS, () => teardown(bestEffort));
    if (!removed && patched(PROVE_CLEANUP)) {
      cleanupFailed = true;
      log.error("Host cleanup could not be confirmed", {
        runId,
        hostId: session?.hostId,
        sessionId: session?.receipt.sessionId,
      });
      if (!closing) throw ApplicationFailure.nonRetryable("Host cleanup could not be confirmed", "cleanup_failed");
    }
    return removed;
  }
  async function clearAndRelease(
    reason: "interrupted" | "ended",
    { closing = false, replacing = false, waits = false } = {},
  ) {
    const after = patched("release-after-cleanup");
    if (!after) await within(CLEAR_MS, () => release(reason));
    const removed = await clearSession(!replacing, closing);
    if (!after || !removed) return removed;
    // Nobody else may give the slot back while the item stays in this stage, and a later run would wait for it for days.
    // So the run doesn't end before control took it, unless it is cancelled.
    if (waits && !cancelled)
      await within(
        undefined,
        () => release(reason),
        () => cancelled,
      );
    else await within(CLEAR_MS, () => release(reason));
    if (slot) log.error("The slot could not be given back", { projectId, itemId, runId });
    return removed;
  }
  async function beforeReplacement() {
    if (!session || !patched(PROVE_CLEANUP)) return teardown();
    await clearSession(false);
  }
  /** A restart keeps its host, and a role keeps its account, also in the next history. */
  const restarting = () => ({
    ...(restartHost && { restartHost, ...(start.role && chosen && { profile: chosen }) }),
    ...(askUntil !== start.askUntil && { askUntil }),
  });
  function note({ askIds }: wire.CommittedTurn) {
    pending.asks.push(...askIds.filter((askId) => !pending.asks.includes(askId)));
  }
  async function read(committed: wire.CommittedTurn) {
    requireValid(settings && committed.turnOutcome);
    publishedPlan = turn?.stagedPlan === true && committed.turnOutcome === "result" && !committed.restart;
    // Known before anything can fail here, so that the end of the run also ends the question.
    note(committed);
    if (committed.turnOutcome === "waiting_for" && session && patched("owner-question-release-v1")) {
      restartHost = session.hostId;
      await beforeReplacement();
      if (!fenced) await attempt();
    }
    if (committed.restart) {
      requireValid(session && committed.turnOutcome === "continue" && !committed.resultRef);
      restartHost = session.hostId;
      await beforeReplacement();
      await release("wait");
      if (!fenced) await attempt();
    }
    approvalPending = committed.turnOutcome === "approval_requested";
    commits++;
    recoveries = 0;
    pending.mailbox = true;
    if (!pending.collection && turn?.objectiveRef === pending.advice[0]) pending.advice.shift();
    resultRef = committed.resultRef;
    await boundaryIO.close(committed.logicalTurn);
    await boundaryIO.observe(settings, false, committed);
    return committed;
  }
  async function abandon(reason: wire.TurnAbandonEvent) {
    requireValid(turn);
    await account();
    const { turn: logicalTurn, fence } = turn.state;
    // Admission may never have written a row. The turn itself must then prove non-launch.
    const notLaunched = turn.notLaunched && patched(METER_TURN);
    const event = notLaunched ? "nothing_presented" : reason;
    const disposition = await io.abandonTurn({
      logicalTurn,
      fence,
      event,
      ...(notLaunched && { notLaunched }),
    });
    let committed: wire.CommittedTurn | undefined;
    if (disposition.variant === "already_committed") {
      leavingProvider = false;
      const stored = await io.readTurn({ logicalTurn, checkpointId: disposition.checkpointId });
      // Before the read: it ends the session when the writer has to restart for a remark.
      if (patched(ACCOUNT_QUOTA) && reportedTurn !== logicalTurn.logicalTurnSeq) {
        requireValid(session);
        const closing = state.tag === "failed" || state.tag === "superseded";
        await report(session.hostId, { logicalTurn, fence }, "success", undefined, closing);
      }
      committed = await read(stored);
    } else {
      requireValid(
        disposition.event === event &&
          runs.logicalTurnTransition({ tag: "reserved", turn: logicalTurn, fence }, { type: event }).ok,
      );
      await boundaryIO.close(logicalTurn);
    }
    // The agent may have changed files, so the next turn is told.
    if (!committed && event !== "nothing_presented") unfinished = true;
    turn = undefined;
    return committed;
  }
  async function move(event: runs.RunEvent, cause: Cause = { causation: { variant: "root", correlationId: runId } }) {
    const next = runs.runTransition(state, event);
    const fromState = state.tag;
    if (next.ok) state = next.value.state;
    const receipt = await io.recordTransition({
      ...base,
      workflowId,
      effectSeq: effectSeq + 1,
      fromState,
      toState: state.tag,
      ...cause,
    });
    requireValid(receipt.runId === runId);
    if (!next.ok) return;
    if (
      (state.tag === "suspended" || state.tag === "stopping" || state.tag === "recovering") &&
      settings &&
      pending.counters.last?.active
    )
      await boundaryIO.observe(settings, false);
    if (fenceState && event.type === "run_fenced") await bump({ type: "fence_revoke", reason: event.reason });
    if (fenceState && (event.type === "stop_authorized" || event.type === "run_cancelled"))
      await bump({ type: "fence_stop" });
    if (fenceState && event.type === "successor_started") await bump({ type: "successor_created" });
    if (fenced && quota.pending()) await quota.afterFence();
    // A run that is stopped or ends gives its slot back on its own, where that has a limit and stops nothing else.
    const leaves =
      state.tag === "stopped" ||
      state.tag === "cancelled" ||
      state.tag === "failed" ||
      state.tag === "superseded" ||
      state.tag === "completed" ||
      (event.type === "turn_committed" && event.outcome === "result");
    for (const effect of next.value.effects) {
      switch (effect.type) {
        case "release_turn_slot":
          if (!leaves)
            await release(
              event.type === "turn_limit" ? "limit" : event.type === "turn_abandoned" ? "turn_abandoned" : "wait",
            );
          break;
        case "withdraw_slot_request":
          if (!leaves) await release("interrupted");
          break;
        case "interrupt_turn": {
          if (!turn) break;
          if (turn.state.tag === "attempt_superseded_exit") {
            const committed = await abandon("stop_or_cancel");
            // Nobody stored the finished turn, and it can't be stored any more. Going on would do its work again.
            if (!committed && effect.interrupt.kind !== "cancel" && patched("finished-turn-first"))
              throw ApplicationFailure.nonRetryable("A finished turn was not committed", "attempt_superseded");
            break;
          }
          const i = effect.interrupt;
          const effects = turn.step(
            i.kind === "fence"
              ? { type: "run_fenced", reason: i.reason }
              : { type: i.kind === "stop" ? "cmd_authorized_stop" : "cmd_cancel" },
          );
          for (const action of effects) if (action.type === "abandon_turn") await abandon(action.reason);
          break;
        }
        case "abandon_turn":
          if (turn) await abandon(effect.reason);
          break;
        case "close_open_waits":
          if (settings) await boundaryIO.waits(settings, true);
          break;
        case "request_successor": {
          requireValid(cause.commandKey);
          count();
          await signalExternal("pipeline.successorRequested.v1", info.parent?.workflowId ?? `wi/${itemId}`, {
            ...base,
            assignmentId,
            commandKey: cause.commandKey,
          } satisfies AllSignals["pipeline.successorRequested.v1"]);
          break;
        }
        default:
          requireValid(false);
      }
    }
  }

  /** The runtime is selected for one assignment and session, so the assembly must use the same session ID. */
  async function select(current: wire.Fence, sessionId: string) {
    const resolution = await io.resolveRuntime({
      projectId,
      itemId,
      traversalId,
      itemManifestRef: stageRuntime.itemManifestRef,
      workflowId,
      effectSeq: effectSeq + 1,
      trigger: { variant: "provision_session", assignmentId, sessionId },
    });
    if (resolution.variant !== "resolved") return { resolution };
    let binding: { role: string; workerStatus: wire.WorkerStatus } | { provider: string; profileId: string };
    const exact = start.role === undefined ? start : chosen;
    const hostId = session?.hostId ?? restartHost ?? settings?.effectiveScope.machineId;
    let status: wire.WorkerStatus | undefined;
    if (!exact || (patched(ACCOUNT_QUOTA) && hostId)) {
      requireValid(id(hostId));
      status = await io.workerStatus(hostId)({ projectId, hostId });
      requireValid(status.projectId === projectId && status.hostId === hostId);
    }
    let chain: readonly string[];
    if (exact) {
      const { provider, profileId } = exact;
      requireValid(provider && profileId);
      binding = { provider, profileId };
      chain = [profileId];
    } else {
      requireValid(start.role && status && settings);
      binding = { role: start.role, workerStatus: status };
      chain = settings.values["project.bindings.{role}"][start.role]?.chain ?? [];
    }
    const polled = wait?.blocked;
    const refreshed =
      status && patched(ACCOUNT_QUOTA)
        ? await quota.beforeChoice(
            status,
            chain,
            polled && "pollable" in polled && polled.pollable ? polled : undefined,
          )
        : [];
    const choice = await io.chooseProfile({
      ...scope,
      fence: current,
      runtimeManifestRef: resolution.runtimeManifestRef,
      selectionRevision: resolution.selectionRevision,
      ...binding,
    });
    if (choice.variant === "selected") {
      pollable = refreshed.some((account) => sameAccount(account, choice));
      if ("workerStatus" in binding) {
        requireValid(
          binding.workerStatus.profiles.some(
            (p) =>
              p.variant === "ready" &&
              p.profileId === choice.profileId &&
              p.provider === choice.provider &&
              p.providerAccountRef === choice.providerAccountRef,
          ),
        );
      } else if (choice.provider !== binding.provider || choice.profileId !== binding.profileId)
        throw ApplicationFailure.nonRetryable(
          `The run needs profile ${binding.profileId} of ${binding.provider}, but was given ${choice.profileId} of ${choice.provider}`,
          "contract_violation",
        );
    }
    return { resolution, choice, checkedHostId: "workerStatus" in binding ? binding.workerStatus.hostId : undefined };
  }
  /** A host on grant, null at the deadline, undefined on interruption or quota wait. */
  async function admit(current: wire.Fence, profile: Selected, checkedHostId?: string) {
    const { provider, providerAccountRef, profileId } = profile;
    const balance = await io.quotaState({ provider, providerAccountRef });
    requireValid(sameAccount(balance, profile));
    if (
      (commits || carried?.session) &&
      session?.pollable &&
      balance.freshness !== "fresh" &&
      runs.isCurrent(session.fence, current)
    )
      await quota.poll(session.hostId, accountOf(profile));
    // A stop may not have been able to give the slot back. The run would wait for itself.
    await release("interrupted");
    const requestId = uuid4();
    slot = { ...base, requestId, fence: current };
    let busy = 0;
    const until = wait?.deadline ?? Date.now() + MAX_REPORTED_QUOTA_WAIT_MS;
    let finish: (() => void) | undefined;
    try {
      while (!interrupted()) {
        finish ??= time(current, { kind: "slot", requestId });
        const answer = await io.admit({ ...base, requestId, assignmentId, fence: current, profileId });
        slotHeldBy = answer.variant === "unavailable" ? (answer.heldBy ?? []) : [];
        if (answer.variant === "granted") {
          slot = { ...slot, reservationIds: answer.reservationIds, generation: answer.generation };
          requireValid(!session || session.hostId === answer.hostId);
          if (checkedHostId !== undefined) requireValid(answer.hostId === checkedHostId);
          else if (start.role && !patched("keep-session-host"))
            requireValid(answer.hostId === settings?.effectiveScope.machineId);
          return answer.hostId;
        }
        if (answer.variant === "binding_exhausted") {
          if (state.tag === "admitting") leaveProvider();
          polling = { ...answer, provider, ...(pollable && { pollable }) };
          await release("limit");
          return;
        }
        if (!patched(PROFILE_WAITS)) await condition(interrupted, "5s");
        else {
          if (interrupted()) return;
          // Space out long waits for a slot so the queue cannot fill the history.
          const left = until - Date.now();
          if (left <= 0) {
            if (!patched("end-busy-run"))
              throw ApplicationFailure.nonRetryable("No slot became available", "provision_failed");
            return null;
          }
          await condition(interrupted, Math.min(left, 5_000 * 2 ** Math.min(busy++, 7)));
        }
      }
    } finally {
      finish?.();
    }
  }
  const now = () => {
    const t = runs.parseWireInstant(new Date().toISOString());
    requireValid(t !== null);
    return t;
  };
  /** The item stops the clock of its stage meanwhile. It ends the wait by itself when this run closes. */
  async function waitForQuota(waits: boolean) {
    if (!start.quotaWaitExtends || waits === (quotaWait !== undefined)) return;
    const at = Date.now();
    const { waitId, since } = quotaWait ?? { waitId: uuid4(), since: at };
    quotaWait = waits ? { waitId, since } : undefined;
    if (askUntil) askUntil = new Date(Date.parse(askUntil) + at - since).toISOString();
    count();
    await signalExternal("pipeline.runWait.v1", info.parent?.workflowId ?? `wi/${itemId}`, {
      projectId,
      itemId,
      assignmentId,
      runId,
      waitId,
      requestId: uuid4(),
      at: new Date(at).toISOString(),
      event: { variant: waits ? "binding_exhausted" : "quota_reset" },
    } satisfies AllSignals["pipeline.runWait.v1"]);
  }
  async function blocked() {
    requireValid(polling);
    if (patched(PROFILE_WAITS)) {
      // The session is bound to this account. Only the parent can start a different run.
      if (state.tag === "admitting") return move({ type: "failover_decided" });
      requireValid(state.tag === "requested");
      const reset = "retryAt" in polling ? polling.retryAt : polling.resetsAt;
      const misses = wait?.misses ?? 0;
      // An elapsed reset is worth one quick check. Repeated stale answers use the ordinary backoff.
      const useReset = reset && (misses === 0 || Date.parse(reset) > Date.now());
      const delay = runs.profileRetryDelayMs(
        { variant: "binding_exhausted", ...(useReset && { resetsAt: reset }) },
        { now },
        misses,
      );
      const deadline = wait?.deadline ?? Date.now() + MAX_REPORTED_QUOTA_WAIT_MS;
      const retryAt = Date.now() + delay;
      if (retryAt > deadline) return move({ type: "provision_failed" });
      wait = { blocked: polling, deadline, retryAt, misses: misses + 1 };
      await waitForQuota(byQuota(polling));
      suspensions++;
    }
    return move({ type: "binding_exhausted" });
  }
  async function provision(
    current: wire.Fence,
    profile: Selected,
    resolution: Resolved,
    hostId: string,
    sessionId: string,
    resume?: wire.AssemblyReceipt,
  ) {
    // Keep the pinned session through reselection if control rejects a stale assembly.
    if (session && !patched("assemble-before-teardown")) await teardown();
    const receipt = await io.recordAssembly({
      ...scope,
      fence: current,
      provider: profile.provider,
      profileId: profile.profileId,
      roleMode: start.roleMode,
      purpose: start.purpose,
      runtimeManifestRef: resolution.runtimeManifestRef,
      selectionRevision: resolution.selectionRevision,
      sessionId,
      ...(resume ? { resumeFromDigest: resume.assemblyDigest } : {}),
      ...(start.delegation ? { delegation: start.delegation } : {}),
    });
    if ("refused" in receipt)
      return receipt.errors.some((e) => e.variant === "auth_isolation_unsupported")
        ? "auth_isolation_unsupported"
        : "provision_failed";
    // The stored assembly binds even a run stopped before it could launch.
    if (start.role && interrupted() && !patched("pin-stopped-assembly")) return;
    chosen = profile;
    if (interrupted()) return;
    await beforeReplacement();
    if (interrupted()) return;
    session = { hostId, receipt, profile, fence: current, native: false, ...(pollable && { pollable }) };
    let result: wire.ProvisionDisposition;
    const finish = time(current, { kind: "preparation" });
    try {
      result = await io.provision(hostId)(receipt);
    } catch (error) {
      const cause = failure(error);
      if (cause instanceof ApplicationFailure && cause.type?.toLowerCase() === "auth_isolation_unsupported")
        return "auth_isolation_unsupported";
      throw error;
    } finally {
      finish();
    }
    if (result.variant !== "ready") return result.variant;
    if (interrupted()) return;
    restartHost = undefined;
    session.native = result.nativeResume === true;
    await io.bindRunToken({
      projectId,
      fence: current,
      assemblyDigest: receipt.assemblyDigest,
      tokenHash: result.tokenHash,
    });
    return "sandbox_ready";
  }
  /**
   * Recovery retains its grant. All other paths acquire and release their own on retry. A resume always begins a new
   * session: the sandbox of the stopped one is gone, so its agent would count on files that are no longer there.
   */
  async function setup(options: { resume?: Cause; current?: wire.Fence } = {}) {
    const { resume } = options;
    const recovering = state.tag === "recovering";
    const replacing = recovering || state.tag === "suspended" || state.tag === "admitting";
    const previous = session;
    /** While the run is stopped, a successor can take over. After that, only the reason is left to say. */
    const notResumed = (cause: Cause, reason: string) => {
      if (state.tag === "stopped") return move({ type: "resume_explicit", providerEligible: false }, cause);
      told = ApplicationFailure.nonRetryable("The stopped run could not begin a new session", reason);
      throw told;
    };
    if (!replacing) await snapshot("next_session");
    let current = options.current;
    let stale = 0;
    let rechecked = false;
    while (!interrupted()) {
      current ??= await attempt();
      if (interrupted()) return;
      try {
        const kept = previous?.native ? previous.receipt : undefined;
        const sessionId = kept?.sessionId ?? uuid4();
        const { resolution, choice, checkedHostId } = await select(current, sessionId);
        if (interrupted()) return;
        if (choice?.variant !== "binding_exhausted") await waitForQuota(false);
        if (choice?.variant !== "selected") {
          if (resume) return notResumed(resume, "provision_failed");
          if (choice?.variant === "binding_exhausted" && (state.tag === "requested" || state.tag === "admitting")) {
            polling = choice;
            return blocked();
          }
          if (replacing) return move({ type: "failover_decided" });
          if (state.tag === "provisioning") return move({ type: "provision_failed" });
          if (patched(PROFILE_WAITS)) {
            if (choice) {
              log.warn("No eligible profile", { runId, ...choice });
              return move({ type: "provision_failed" });
            }
            // An unavailable or parked runtime can still be replaced by a settings change.
            if (!(await condition(wake, MAX_REPORTED_QUOTA_WAIT_MS))) return move({ type: "provision_failed" });
          } else await condition(wake);
          return;
        }
        requireValid(resolution.variant === "resolved");
        // Recorded before the wait for a slot and a sandbox: nobody has to act for the run any more.
        if (resume && state.tag === "stopped") await move({ type: "resume_explicit", providerEligible: true }, resume);
        if (interrupted()) return;
        const hostId = recovering ? previous?.hostId : await admit(current, choice, checkedHostId);
        if (interrupted()) return;
        if (!hostId) {
          if (resume) return notResumed(resume, "provision_failed");
          if (state.tag === "suspended") return hostId === null ? move({ type: "failover_decided" }) : undefined;
          if (hostId === null || state.tag === "provisioning") return move({ type: "provision_failed" });
          // The account could have become blocked between choice and grant. Ask about the whole chain
          // before waiting for this one account. Bound the retry if the answers keep racing.
          if (switching && state.tag === "requested" && !rechecked) {
            rechecked = true;
            continue;
          }
          return blocked();
        }
        wait = undefined;
        requireValid(!restartHost || restartHost === hostId);
        requireValid(!replacing || (previous?.hostId ?? restartHost) === hostId);
        if (state.tag === "requested") await move({ type: "slots_granted" });
        if (interrupted()) return;
        const result = await provision(current, choice, resolution, hostId, sessionId, kept);
        if (!result || interrupted()) return;
        if (resume) {
          if (result !== "sandbox_ready") return notResumed(resume, result);
          return release("wait");
        }
        if (!replacing) return move({ type: result });
        if (result === "sandbox_ready") return current;
        if (recovering) return exhausted();
        return move({ type: state.tag === "suspended" ? "failover_decided" : result });
      } catch (error) {
        const cause = failure(error);
        // An unavailable host at initial setup has seen no turn. close still has to prove the fence.
        if (
          !resume &&
          !replacing &&
          error instanceof ActivityFailure &&
          (error.activityType === "session.workerStatus.v1" || error.activityType === "session.provision.v1")
        )
          return move({ type: "provision_failed" });
        if (!(cause instanceof ApplicationFailure && cause.type === "stale_revision")) throw error;
        if (patched(PROFILE_WAITS) && ++stale > MAX_STALE_RETRIES) throw error;
        if (!recovering) await release("interrupted");
        current = undefined;
      }
    }
  }

  async function reserve(current: wire.Fence, adoption?: wire.TurnReservationRequest["adoption"]) {
    return io.reserveTurn({
      requestId: uuid4(),
      projectId,
      assignmentId,
      fence: current,
      ...(adoption ? { adoption } : {}),
    });
  }

  // Journal adoption changes the committing attempt. Account for the attempt that actually ran the program.
  async function report(
    hostId: string,
    { logicalTurn, fence }: Pick<wire.TurnExecution, "logicalTurn" | "fence">,
    outcome: wire.QuotaTurn["outcome"],
    resetsAt?: string,
    defer = false,
  ) {
    requireValid(chosen);
    if (logicalTurn.logicalTurnSeq === turn?.state.turn.logicalTurnSeq) reportedTurn = logicalTurn.logicalTurnSeq;
    await quota.record(
      hostId,
      pollable,
      {
        account: accountOf(chosen),
        logicalTurn,
        fence,
        outcome,
        ...(resetsAt && { resetsAt }),
      },
      defer,
    );
  }

  async function observed(hostId: string, result: wire.TurnExecutionResult, defer = false) {
    requireValid(chosen);
    if (result.quotaObservation) await quota.observe(chosen, result.quotaObservation, defer);
    if (result.variant === "limit_hit") await report(hostId, result, "limit", result.resetsAt, defer);
  }

  async function journalQuota(lost: UnreadTurn, journal: wire.JournalRef | undefined, defer = false) {
    const found = journal?.variant === "found" ? journal : undefined;
    if (found && !patched(ACCOUNT_QUOTA)) return;
    if (found?.result) return observed(lost.hostId, found.result, defer);
    const fence = lost.outageFence ?? (found?.loss?.reason === "provider_unavailable" ? found.fence : undefined);
    if (!lost.outageReported && fence) {
      if (lost.outageFence) lost.outageReported = true;
      await report(lost.hostId, { logicalTurn: lost.logicalTurn, fence }, "outage", undefined, defer);
    }
  }

  /** The turn is finished work. A waiting command comes after its commit, or a later turn would do it again. */
  async function commit(result: Completion) {
    requireValid(turn?.batchId && fenceState?.tag === "live");
    const { fence } = fenceState;
    const { turn: logicalTurn } = turn.state;
    const { journalRef, journalDigest } = result;
    let stored: wire.TurnDisposition;
    let prepared: wire.TurnCommit;
    try {
      prepared = await io.prepareCommit({ logicalTurn, fence, batchId: turn.batchId, journalRef, journalDigest });
      if (interrupted() && !patched("finished-turn-first")) return;
      // Remember the plan before sending the commit. The answer can come through abandon instead.
      turn.stagedPlan = prepared.stagedRequestIds.length > 0;
      stored = await io.commitTurn(prepared);
    } catch (error) {
      const cause = failure(error);
      if (!(cause instanceof ApplicationFailure && cause.type === "attempt_superseded")) throw error;
      turn.step({ type: "attempt_superseded" });
      await condition(interrupted);
      return;
    }
    requireValid(
      stored.checkpointId === prepared.checkpointId &&
        stored.logicalTurn.projectId === projectId &&
        stored.logicalTurn.assignmentId === assignmentId &&
        stored.logicalTurn.logicalTurnSeq === logicalTurn.logicalTurnSeq,
    );
    const logical = runs.logicalTurnTransition(
      { tag: "reserved", turn: logicalTurn, fence: turn.state.fence },
      { type: "commit", fence: stored.committedFence, current: fenceState, digest: journalDigest },
    );
    requireValid(logical.ok && logical.value.state.tag === "committed");
    if (patched(ACCOUNT_QUOTA)) {
      requireValid(session);
      await report(session.hostId, result, "success");
    }
    const key = { logicalTurn, checkpointId: stored.checkpointId };
    // Older histories recorded the transition before reading the checkpoint.
    const committed = patched("read-turn-before-transition") ? await io.readTurn(key) : undefined;
    if (committed) note(committed);
    const outcome = committed?.turnOutcome ?? result.turnOutcome;
    requireValid(
      committed?.restart ? result.turnOutcome === "result" && outcome === "continue" : outcome === result.turnOutcome,
    );
    turn.step({ type: "turn_committed", outcome });
    await move({ type: "turn_committed", outcome }, { causeRef: stored.checkpointId });
    const storedTurn = committed ?? (await io.readTurn(key));
    requireValid(storedTurn.turnOutcome === outcome);
    await read(storedTurn);
    turn = undefined;
    unfinished = false;
  }

  async function switchProfile(cause: "limit" | "outage") {
    requireValid(turn);
    const { turn: logicalTurn } = turn.state;
    turn.step({ type: cause === "limit" ? "policy_failover_next_profile" : "provider_down" });
    // The superseded state is terminal. First let storage settle a racing checkpoint.
    const committed = await abandon("failover_fresh_session");
    if (committed) return settled(committed);
    if (cause === "limit") {
      if (state.tag === "recovering")
        await move({ type: "attempt_started", turn: logicalTurn, providerEligible: true });
      await move({ type: "turn_abandoned", waitingFor: false });
      await move({ type: "binding_exhausted" });
    }
    if (interrupted()) return;
    log.info("Requesting a fresh run after a provider refusal. Unfinished edits will be lost.", {
      runId,
      provider: chosen?.provider,
      cause,
    });
    await move({ type: "failover_decided" });
  }

  async function limit(result: Extract<wire.TurnExecutionResult, { variant: "limit_hit" }>) {
    requireValid(turn && session);
    if (switching) return switchProfile("limit");
    const { profile, hostId } = session;
    polling = {
      variant: "binding_exhausted",
      hostId,
      provider: profile.provider,
      providerAccountRef: profile.providerAccountRef,
      ...(result.resetsAt ? { resetsAt: result.resetsAt, reportedReset: patched(REPORTED_QUOTA_RESET) } : {}),
    };
    if (patched("finished-turn-first")) {
      // No turn continues in an old session, so after the wait it starts again under a new number, like any lost turn.
      const { turn: logicalTurn } = turn.state;
      const { collection } = pending;
      await release("limit");
      const committed = await abandon("fresh_rehydration");
      if (committed) return settled(committed);
      if (!collection) pending.mailbox = true;
      if (state.tag === "recovering")
        await move({ type: "attempt_started", turn: logicalTurn, providerEligible: true });
      await move({ type: "turn_abandoned", waitingFor: false });
      session.native = false;
      requireValid(fenceState);
      if (runs.isCurrent(session.fence, fenceState.fence)) await attempt();
      return move({ type: "binding_exhausted" });
    }
    turn.step({ type: "policy_wait_reset" });
    const handoff = turn.state;
    requireValid(handoff.tag === "suspended_handoff");
    await move({ type: "turn_limit", handoff });
  }

  async function exhausted() {
    turn?.step({ type: "recovery_exhausted" });
    return move({ type: "recovery_exhausted" });
  }

  /** Ends the run for good. Its outcome has no word for this reason, so the run fails with it once all is closed. */
  async function end(type: string, message: string, ...details: string[]) {
    told = ApplicationFailure.nonRetryable(message, type, ...details);
    return exhausted();
  }

  function withheld(reason: string | undefined) {
    if (reason === "out_of_scope" && start.delegation?.variant === "helper")
      return ApplicationFailure.nonRetryable("The helper wrote outside its declared paths", reason);
    if (reason === "brief_withheld")
      return ApplicationFailure.nonRetryable("The research brief did not pass the secret scan", reason);
    if (reason === "invalid_bug_result" || reason === "bug_result_withheld")
      return ApplicationFailure.nonRetryable("The bug result was invalid or withheld", reason);
    if (reason === "invalid_brief" || reason === "invalid_report" || reason === "report_withheld")
      return ApplicationFailure.nonRetryable("The research result was invalid or withheld", reason);
    if (reason !== PROTECTED_VALUE) return;
    return ApplicationFailure.nonRetryable(
      "An output of the agent contained a protected value, such as a login or the address of the account. It was withheld, and the run was ended",
      PROTECTED_VALUE,
    );
  }

  /** Does the work, and gives it up after this time. False when it failed or was given up. Without `ms` only `stop` cuts it short. */
  async function within(ms: number | undefined, work: () => Promise<unknown>, stop = () => false) {
    const scope = new CancellationScope({ cancellable: true });
    let done: boolean | undefined;
    const end = scope.run(work).then(
      () => {
        done = true;
      },
      (cause: unknown) => {
        done = false;
        log.warn("A step of the run's end failed", { runId, cause: String(cause) });
      },
    );
    const over = () => done !== undefined || stop();
    await (ms === undefined ? condition(over) : condition(over, ms));
    scope.cancel();
    await end;
    return done === true;
  }
  /** Takes note of how a turn ended. Only a journal that says so shows that the turn is no reason to stop. */
  function judge(lost: UnreadTurn, journal: wire.JournalRef | undefined) {
    const matches = (attemptId: string, logicalTurn: wire.LogicalTurn) =>
      attemptId === lost.attemptId && logicalTurn.logicalTurnSeq === lost.logicalTurn.logicalTurnSeq;
    const agrees = journal?.variant === "found" && journal.loss?.submissionPhase === "before_input";
    // The host's before-input report stands only without a journal, or if the journal says the same.
    if (
      turn?.notLaunched &&
      matches(turn.state.fence.attemptId, turn.state.turn) &&
      journal?.variant !== "missing" &&
      patched("check-launch-against-journal") &&
      !(agrees && patched("trust-unsent-journal"))
    )
      turn.notLaunched = false;
    if (handed && matches(handed.attemptId, handed.logicalTurn)) handed = undefined;
    unread = unread.filter(({ attemptId, logicalTurn }) => !matches(attemptId, logicalTurn));
    const refusal = journal?.variant === "found" && withheld(journal.loss?.reason);
    if (refusal) told = refusal;
    // A file that says only that the turn began was cut off before the host could write down what it saw.
    else if (journal?.variant !== "found" || journal.phase === "started") unread = [...unread, lost];
  }
  async function lastJournal(hostId: string, request: wire.JournalRequest) {
    let journal: wire.JournalRef | undefined;
    await within(JOURNAL_READ_MS, async () => {
      journal = await io.readJournal(hostId)(request);
    });
    return journal;
  }
  /**
   * Finds out how the handed turn ended, before it or its fence is given up. After a stop or a cancel the host reports
   * only that, and its journal has the rest. It answers once the turn has ended there. `again`: the journals of earlier
   * turns that were stopped are asked for once more, because after this fence control answers for none.
   */
  async function account(again = false) {
    if (!fenceState) return;
    const { fence } = fenceState;
    const asked = [...(handed ? [handed] : []), ...(again && !fenced ? unread.filter(({ stopped }) => stopped) : [])];
    await Promise.all(
      asked.map(async (turn) => {
        const { logicalTurn, attemptId: originalAttemptId, hostId } = turn;
        const journal = await lastJournal(hostId, { ...base, logicalTurn, originalAttemptId, fence });
        judge(turn, journal);
        // An abandonment can reach here before close starts. Only the fence releases these writes.
        await journalQuota(turn, journal, true);
      }),
    );
  }

  async function settled({ logicalTurn, checkpointId, turnOutcome }: wire.CommittedTurn) {
    if (state.tag === "recovering") await move({ type: "attempt_started", turn: logicalTurn, providerEligible: true });
    await move({ type: "turn_committed", outcome: turnOutcome }, { causeRef: checkpointId });
  }

  /** Every read asks about the same lost attempt under the same replacement fence. */
  async function recoveryJournal(hostId: string, request: wire.JournalRequest) {
    // Older histories could go straight from a timeout to failover.
    if (!patched("bounded-journal-recovery"))
      return io
        .readJournal(hostId)(request)
        .catch((error: unknown) => {
          if (!(failure(error) instanceof TimeoutFailure)) throw error;
          return { variant: "host_unreachable" } as const;
        });

    const until = Date.now() + RECOVERY_READ_MS;
    let delay = 5_000;
    while (!interrupted() && Date.now() < until) {
      execution = new CancellationScope({ cancellable: true });
      try {
        return await execution.run(() => io.readJournal(hostId, until - Date.now())(request));
      } catch (error) {
        if (interrupted() && isCancellation(error)) break;
        const cause = failure(error);
        const unavailable =
          cause instanceof TimeoutFailure ||
          (cause instanceof ApplicationFailure &&
            (cause.type === "journal_unavailable" || cause.type === "host_unreachable"));
        if (!unavailable) {
          // A permanent refusal proves no end. Don't repeat it when closing the run.
          if (handed) {
            const lost = handed;
            judge(lost, undefined);
            if (lost.outageFence && patched("store-unread-outage")) await journalQuota(lost, undefined, true);
          }
          throw error;
        }
      } finally {
        execution = undefined;
      }
      const left = until - Date.now();
      if (interrupted() || left <= 0 || (await condition(interrupted, Math.min(delay, left)))) break;
      delay = Math.min(30_000, delay * 2);
    }
    // Make the interrupt's final check here, while a sealed turn can still be committed before the fence.
    if (interrupted()) return lastJournal(hostId, request);
  }

  async function recover() {
    requireValid(session && turn && settings);
    const finishFirst = patched("finished-turn-first");
    const spent = ++recoveries > settings.values["run.max_recoveries"];
    if (spent && !finishFirst) return exhausted();
    const previous = turn;
    const { turn: logicalTurn, fence: priorFence } = turn.state;
    const { hostId } = session;
    const current = await attempt();
    requireValid(fenceState);
    const journal = await recoveryJournal(hostId, {
      ...base,
      logicalTurn,
      originalAttemptId: priorFence.attemptId,
      fence: current,
    });
    const lost = handed ?? { logicalTurn, attemptId: priorFence.attemptId, hostId, stopped: false };
    const found = journal?.variant === "host_unreachable" ? undefined : journal;
    judge(lost, found);
    if (found?.variant === "found" && patched(ACCOUNT_QUOTA)) {
      requireValid(runs.isCurrent(priorFence, found.fence) && found.batchId === turn.batchId);
      if (found.phase === "completed") leavingProvider = false;
      else if (switching && (found.phase === "limit_hit" || found.loss?.reason === "provider_unavailable"))
        leaveProvider();
      await journalQuota(lost, found);
    } else if (lost.outageFence) await journalQuota(lost, found);
    if (!journal) {
      if (interrupted()) return;
      log.warn("The turn journal could not be read before recovery expired", { runId, logicalTurn, hostId });
      // The usual cleanup comes after recording failure. Ask first here, because a stored commit wins.
      session.native = false;
      const committed = await CancellationScope.withTimeout(END_MS, () => abandon("failover_fresh_session")).catch(
        (error: unknown) => {
          if (isCancellation(error)) throw overdueFailure();
          throw error;
        },
      );
      return committed ? settled(committed) : end("journal_unread", "The end of the last turn could not be read");
    }
    if (told && patched(PROTECTED_VALUE)) return exhausted();
    const finished = journal.variant === "found" && journal.phase === "completed";
    if (interrupted() && !(finished && finishFirst)) return;
    if (lost.outageFence && (journal.variant !== "found" || journal.phase === "started")) {
      // The refusal is known, but there is no proof of what the host showed.
      const committed = await abandon("failover_fresh_session");
      return committed ? settled(committed) : exhausted();
    }
    // A sealed answer or refusal needs no further attempt.
    const outage =
      journal.variant === "found" &&
      journal.phase === "lost" &&
      (lost.outageFence !== undefined || journal.loss?.reason === "provider_unavailable");
    const refusal = switching && (outage || (journal.variant === "found" && journal.phase === "limit_hit"));
    if (spent && !finished && !refusal) {
      const reason = journal.variant === "found" && journal.phase === "lost" ? journal.loss?.reason : undefined;
      if ((reason === "progress_silent" || reason === "progress_loop") && patched("end-stalled-run"))
        return end(
          reason,
          reason === "progress_silent"
            ? "The agent showed no activity after several starts"
            : "The agent repeated the same failing call after several starts",
        );
      return exhausted();
    }
    if (journal.variant === "found") {
      requireValid(runs.isCurrent(priorFence, journal.fence) && journal.batchId === turn.batchId);
      const until = Date.now() + INGESTION_WAIT_MS;
      while (true) {
        const ingestion = await io.ingestJournal(base);
        requireValid(ingestion.projectId === projectId && (ingestion.runId === undefined || ingestion.runId === runId));
        if (interrupted() && !(finished && finishFirst)) return;
        if (ingestion.entries.some((e) => e.variant !== "committed")) return exhausted();
        if (ingestion.status === "complete") break;
        // Nothing says when the journal will be complete, so a command ends the wait, and so does the limit.
        if (finishFirst && Date.now() >= until) return exhausted();
        if (await condition(interrupted, "5s")) return;
      }
      if (journal.result?.quotaObservation && !patched(REPORTED_QUOTA_RESET))
        await io.observe(journal.result.quotaObservation);
      if (switching && outage) return switchProfile("outage");
      if (journal.phase === "limit_hit") {
        requireValid(journal.result?.variant === "limit_hit");
        turn.step({ type: "journal_limit", turn: logicalTurn, fence: priorFence });
        return limit(journal.result);
      }
    }
    // A lost turn never continues in its old session. It starts again under a new number.
    session.native =
      !finishFirst &&
      session.native &&
      settings.values["pack.runs.resume_policy"] === "resume_same_session" &&
      (journal.variant === "missing" || (journal.variant === "found" && !!journal.resumeRef));
    const row = { tag: "reserved", turn: logicalTurn, fence: priorFence } as const;
    const plan = runs.recoveryPlan(
      journal.variant !== "found"
        ? { status: journal.variant }
        : { status: journal.phase === "completed" ? "completed" : "started", turn: journal.logicalTurn },
      {
        current: fenceState,
        predecessorId: null,
        bump: "new_attempt",
        native: session.native ? "resumable" : "gone",
      },
      row,
      { nativeResumeAcrossRuns: false },
    );
    requireValid(plan.ok && plan.value.action !== "committed");
    const { continuation } = plan.value;
    if (continuation === "failover_fresh_session") {
      turn.step({ type: "provider_down" });
      return move({ type: "failover_decided" });
    }
    const collection = pending.collection;
    if (continuation === "fresh_rehydration") {
      const committed = await abandon(continuation);
      if (committed) return settled(committed);
    }
    const sealed = continuation === "adopt_completed_journal";
    const replacement = sealed && patched("commit-sealed-before-provision") ? current : await setup({ current });
    if (!replacement || (interrupted() && !(sealed && finishFirst))) return;
    if (continuation === "fresh_rehydration" && (collection || pending.due.length)) {
      if (!collection) pending.mailbox = true;
      await move({ type: "attempt_started", turn: logicalTurn, providerEligible: true });
      return move({ type: "turn_abandoned", waitingFor: false });
    }
    let adoption: wire.TurnReservationRequest["adoption"];
    if (continuation !== "fresh_rehydration") {
      requireValid(continuation === "adopt_native_resume" || sealed);
      requireValid(runs.logicalTurnTransition(row, { type: continuation, fence: replacement }).ok);
      if (sealed) {
        requireValid(journal.variant === "found");
        adoption = { variant: continuation, turn: logicalTurn, priorFence, journalDigest: journal.digest };
      } else adoption = { variant: continuation, turn: logicalTurn, priorFence };
    }
    const reserved = await reserve(replacement, adoption);
    turn = previous;
    turn.step({ type: "attempt_replaced", turn: reserved, fence: replacement, continuation });
    if (!adoption) {
      delete turn.batchId;
      if (turn.objectiveRef !== pending.advice[0]) delete turn.objectiveRef;
    }
    turn.notLaunched = !sealed;
    turn.adopted = continuation === "adopt_native_resume";
    await move({ type: "attempt_started", turn: reserved, providerEligible: true });
    if (sealed && (finishFirst || !interrupted())) {
      requireValid(journal.variant === "found" && journal.result?.variant === "completed");
      await commit(journal.result);
    }
  }

  async function execute() {
    requireValid(turn && settings && session);
    // An offer can expire or be withdrawn while the slot or binding is pending.
    const offered = offer();
    const withdrawn = () =>
      pending.collection !== undefined &&
      (!offered ||
        Date.parse(offered.collectUntil) <= Date.now() ||
        pending.gates.some((g) => g.triggerId === pending.collection && g.variant !== "offer"));
    const invocation = await turn.present(io, () => interrupted() || withdrawn(), unfinished);
    if (interrupted()) return;
    if (!invocation) {
      turn.step({ type: "inbox_empty", objectiveWaiting: pending.asks.length > 0 });
      const waitingFor = turn.state.tag === "awaiting_input_handoff";
      if (withdrawn()) pending.mailbox = true;
      const committed = await abandon("nothing_presented");
      if (committed) return settled(committed);
      return move({ type: "turn_abandoned", waitingFor });
    }
    await boundaryIO.observe(settings, true);
    if (interrupted()) return;
    if (settings.values["spend.hard_cap"].variant !== "off" && patched(METER_TURN)) {
      const { logicalTurn, fence } = invocation;
      let decision: wire.TurnMeterResult["decision"];
      try {
        ({ decision } = await io.meterTurn({ projectId, logicalTurn, fence, snapshotRef: settings.snapshotRef }));
      } catch (error) {
        const cause = failure(error);
        if (cause instanceof ApplicationFailure && cause.type === "attempt_superseded") {
          await condition(interrupted);
          return;
        }
        if (!(error instanceof ActivityFailure)) throw error;
        decision = "spend_unknown";
      }
      if (interrupted()) return;
      if (decision !== "allow") {
        turn.step({ type: "crash_before_input" });
        await move({ type: "turn_lost" });
        return end(
          decision,
          decision === "spend_limit" ? "The spending limit was reached" : "Could not check spending",
        );
      }
    }
    turn.notLaunched = false;
    let result: wire.TurnExecutionResult;
    execution = new CancellationScope({ cancellable: true });
    try {
      const run = io.runTurn(session.hostId);
      const { turn: logicalTurn, fence } = turn.state;
      handed = { logicalTurn, attemptId: fence.attemptId, hostId: session.hostId, stopped: true };
      let done = false;
      const finish = time(fence, { kind: "run_turn", logicalTurnSeq: logicalTurn.logicalTurnSeq });
      const invocationResult = execution
        .run(() => run(invocation))
        .then(
          (value) => {
            done = true;
            finish();
            return { value };
          },
          (error: unknown) => {
            done = true;
            finish();
            return { error };
          },
        );
      if (pending.deadline !== undefined && !(await condition(() => done, Math.max(1, pending.deadline - Date.now()))))
        await boundaryIO.observe(settings, true);
      const settled = await invocationResult;
      if ("error" in settled) throw settled.error;
      result = settled.value;
      handed = undefined;
    } catch (error) {
      if (interrupted() && isCancellation(error)) return;
      // Noted before anything is stored: a stop that comes while that waits didn't end this turn.
      if (handed && !interrupted()) handed = { ...handed, stopped: false };
      const loss = turn.lose(error);
      // For a chain, read the sealed outcome before recording an outage. A result wins and the
      // account accepts just one report for the attempt.
      if (loss.reason === "provider_unavailable" && patched(ACCOUNT_QUOTA)) {
        if (switching && handed) {
          handed.outageFence = invocation.fence;
          leaveProvider();
        } else {
          if (handed) handed.outageReported = true;
          await report(session.hostId, invocation, "outage");
        }
      }
      const refusal = withheld(loss.reason);
      if (refusal) {
        // Noted first: whatever fails from here on, this stays the reason.
        handed = undefined;
        told = refusal;
      }
      await move({ type: "turn_lost" });
      if (told && patched(PROTECTED_VALUE)) return exhausted();
      // Another attempt would meet the same line, and another provider is not what is missing.
      const unknown = /^unknown_frame(?:_(.+))?$/.exec(loss.reason ?? "");
      if (unknown && !interrupted() && patched(UNKNOWN_FRAME))
        return end(UNKNOWN_FRAME, "The agent's program printed a line that is not known here", unknown[1] ?? "unnamed");
      // The same holds for everything else that doesn't fit. Only a history from before goes on below.
      if (loss.failoverCause && !interrupted() && patched(PROGRAM_MISMATCH))
        return end(PROGRAM_MISMATCH, "The agent's program doesn't fit this factory", loss.reason ?? "unnamed");
      if (loss.failoverCause && !interrupted()) {
        turn.step({ type: loss.failoverCause });
        await move({ type: "failover_decided" });
      }
      return;
    } finally {
      execution = undefined;
    }
    if (switching && result.variant === "limit_hit") leaveProvider();
    if (patched(ACCOUNT_QUOTA)) await observed(session.hostId, result);
    if (interrupted() && !(result.variant === "completed" && patched("finished-turn-first"))) return;
    turn.step({ type: "adapter_turn_started" });
    if (result.quotaObservation && !patched(REPORTED_QUOTA_RESET)) await io.observe(result.quotaObservation);
    if (result.variant === "limit_hit") {
      turn.step({ type: "adapter_turn_limit" });
      return limit(result);
    }
    turn.step({ type: "adapter_turn_completed" });
    await commit(result);
  }

  async function suspended() {
    requireValid(polling);
    const commanded = () => pending.commands.length > 0;
    if (wait) {
      requireValid(settings && fenceState && !session && !slot && !turn);
      if (
        suspensions &&
        (suspensions >= settings.values["run.turns_per_history"] || workflowInfo().continueAsNewSuggested)
      )
        return continueAsNew(start, {
          ...restarting(),
          wait,
          ...(quotaWait && { quotaWait }),
          settings,
          pending,
          effectSeq,
          fenceState,
          unread,
        } satisfies Continued);
    }
    if ("retryAt" in polling) {
      const left = wait
        ? wait.retryAt - Date.now()
        : runs.profileRetryDelayMs({ variant: "binding_exhausted", resetsAt: polling.retryAt }, { now }, 0);
      if (left > 0 && (await condition(commanded, left))) return;
      return move({ type: "quota_reset" });
    }
    const { hostId, provider, providerAccountRef } = polling;
    // Histories that retained a turn must still resume their reservation after a successful poll.
    const retrySelection = !turn && patched(PROFILE_WAITS);
    if (!wait && (retrySelection || polling.reportedReset) && quotaRetries >= MAX_QUOTA_RETRIES)
      throw ApplicationFailure.nonRetryable(`The run still hit a plan limit of ${provider}`, "quota_retries_exhausted");
    const delay = wait
      ? wait.retryAt - Date.now()
      : runs.profileRetryDelayMs(polling, { now }, retrySelection ? quotaRetries : misses);
    if (polling.reportedReset && delay > MAX_REPORTED_QUOTA_WAIT_MS && patched("bound-reported-quota-wait"))
      throw ApplicationFailure.nonRetryable(
        `The reported plan limit reset of ${provider} is more than eight days away`,
        "quota_reset_too_far",
      );
    if (delay > 0 && (await condition(commanded, delay))) return;
    if (polling.reportedReset || (!wait && retrySelection && patched(ACCOUNT_QUOTA))) {
      quotaRetries++;
      return move({ type: "quota_reset" });
    }
    if (wait && patched(ACCOUNT_QUOTA)) {
      if (polling.pollable) await quota.poll(hostId, { provider, providerAccountRef });
      return move({ type: "quota_reset" });
    }
    delete polling.resetsAt;
    const reading = await io.pollQuota(hostId)({ projectId, provider, providerAccountRef });
    if (!patched(REPORTED_QUOTA_RESET)) await io.observe(reading);
    const balance = await io.quotaState({ provider, providerAccountRef });
    requireValid(sameAccount(balance, polling));
    if (retrySelection) {
      // A stream-only account can tell us more only after another selection and capacity check.
      if (!wait) quotaRetries++;
      if (!interrupted()) await move({ type: "quota_reset" });
      return;
    }
    if (
      reading.variant === "unavailable" &&
      (balance.freshness === "unknown" || (balance.freshness === "stale" && patched("end-stale-quota-wait")))
    )
      throw ApplicationFailure.nonRetryable(
        `The run hit a plan limit of ${provider}, and nothing here can read when the limit ends`,
        "quota_unreadable",
      );
    if (balance.freshness !== "fresh" || balance.availability !== "available") {
      misses++;
      return;
    }
    misses = 0;
    if (turn && session) {
      if (!session.native) return move({ type: "failover_decided" });
      if (!(await setup())) return;
    }
    if (!interrupted()) await move({ type: "quota_reset" });
  }

  async function admission() {
    requireValid(fenceState?.tag === "live");
    if ((!session || !runs.isCurrent(session.fence, fenceState.fence)) && !(await setup({ current: fenceState.fence })))
      return;
    requireValid(session);
    const { fence, profile } = session;
    const hostId = slot?.reservationIds ? session.hostId : await admit(fence, profile);
    if (interrupted()) return;
    if (hostId === null) return move({ type: "provision_failed" });
    if (!hostId) return blocked();
    const prior = turn;
    const reserved = await reserve(
      fence,
      prior ? { variant: "adopt_native_resume", turn: prior.state.turn, priorFence: prior.state.fence } : undefined,
    );
    turn = new Turn(reserved, fence);
    if (prior?.batchId) {
      turn.batchId = prior.batchId;
      turn.adopted = true;
      if (prior.objectiveRef) turn.objectiveRef = prior.objectiveRef;
    } else {
      const gate = offer();
      if (gate) pending.collection = gate.triggerId;
      const objective = gate?.offerRef ?? pending.advice[0];
      if (objective) turn.objectiveRef = objective;
    }
    if (!pending.collection) pending.mailbox = false;
    await move({ type: "turn_reserved", turn: reserved });
  }

  async function command(c: Pending["commands"][number]) {
    if ("successorRunId" in c) {
      await move({ type: "successor_started" }, { causeRef: c.successorRunId });
      if (state.tag === "superseded") successorRunId = c.successorRunId;
      return;
    }
    const source: Cause =
      "commandKey" in c && c.commandKey
        ? { commandKey: c.commandKey }
        : c.causeRef
          ? { causeRef: c.causeRef }
          : { causation: { variant: "root", correlationId: runId } };
    if (!("kind" in c)) return move({ type: "run_fenced", reason: c.reason }, source);
    if (c.kind === "resume") {
      if (state.tag === "stopped") {
        // Finished work needs no sandbox, so nothing that fails there may cost it.
        if (resultRef) return move({ type: "resume_explicit", providerEligible: true }, source);
        pending.mailbox = true;
        // The run only waits for the owner. The answer brings the next session, as it would have without the stop.
        // The stop ended the attempt. Without a live one storage refuses the answer, and later the next session.
        if (pending.asks.length && restartHost && !turn && patched("owner-question-resume-v1")) {
          if (fenced) await attempt();
          return move({ type: "resume_explicit", providerEligible: true }, source);
        }
        await setup({ resume: source });
      } else await move({ type: "resume_explicit", providerEligible: false }, source);
      return;
    }
    if (c.kind === "cancel") cancel = source;
    await move({ type: c.kind === "stop" ? "stop_authorized" : "run_cancelled" }, source);
  }

  async function loop(): Promise<wire.RunOutcome> {
    while (true) {
      switch (state.tag) {
        case "completed":
          requireValid(resultRef);
          return { variant: "completed", runId, resultRef };
        case "cancelled":
          return { variant: "cancelled", runId };
        case "failed":
          return { variant: "failed", runId, cause: state.reason };
        case "superseded":
          return successorRunId
            ? { variant: "superseded", runId, cause: "successor_started", successorRunId }
            : { variant: "superseded", runId, cause: "failover_decided" };
      }
      if (state.tag === "stopped") {
        leavingProvider = false;
        wait = undefined;
        await waitForQuota(false);
        // A resume must start with a fresh session, even when it arrived during the stop.
        await clearAndRelease("interrupted");
        if (told) throw told;
        if (cancel) {
          await move({ type: "run_cancelled" }, cancel);
          continue;
        }
      }
      const [first] = pending.commands;
      if (first && "kind" in first && first.kind === "resume") {
        // What came after a resume overrules it, and must not wait for what the resume would set up.
        if (interrupted()) {
          pending.commands.shift();
          continue;
        }
        // It answers the stop that is being carried out, so it waits until the run is stopped.
        if (state.tag === "stopping") {
          await move({ type: "interrupt_confirmed" });
          continue;
        }
      }
      const next = pending.commands.shift();
      if (next) {
        await command(next);
        continue;
      }
      if (pending.dirty) await snapshot("next_turn");
      // Resume returns to idle. It cannot grant an outstanding approval.
      if (state.tag === "idle" && approvalPending) {
        await condition(wake);
        continue;
      }
      if (state.tag === "awaiting_input" || (state.tag === "idle" && pending.asks.length)) {
        requireValid(settings);
        const { deadline, expired } = await boundaryIO.waits(settings);
        if (!pending.asks.length) {
          pending.mailbox = true;
          if (state.tag === "awaiting_input") await move({ type: expired ? "ask_no_answer" : "input_available" });
        } else {
          const ready = () => wake() || boundaryIO.answerReady();
          if (deadline === undefined) await condition(ready);
          else await condition(ready, Math.max(1, deadline - Date.now()));
        }
        continue;
      }
      switch (state.tag) {
        case "requested":
          await setup();
          break;
        case "idle": {
          await boundaryIO.gates(!resultRef);
          if (resultRef) {
            await move({ type: "task_result_submitted" }, { causeRef: resultRef });
            break;
          }
          requireValid(settings && (session || restartHost) && fenceState);
          if (commits >= settings.values["run.turns_per_history"]) {
            return continueAsNew(start, {
              ...(session && { session }),
              ...restarting(),
              settings,
              pending,
              effectSeq,
              fenceState,
              ...(quotaRetries > 0 && { quotaRetries }),
              ...(unknown ? {} : { unread }),
            } satisfies Continued);
          }
          const runnable = () => (pending.due.length ? !!offer() : pending.mailbox);
          if (!runnable()) {
            await condition(() => wake() || pending.gates.length > 0 || runnable());
            break;
          }
          await snapshot("next_turn");
          if (!wake() && !pending.gates.length)
            await move({
              type: "admit_requested",
              inputAvailable: runnable(),
              paused: false,
              ownerInput: false,
            });
          break;
        }
        case "admitting":
          await admission();
          break;
        case "in_turn":
          await execute();
          break;
        case "recovering":
          await recover();
          break;
        case "suspended":
          await suspended();
          break;
        case "stopping":
          await move({ type: "interrupt_confirmed" });
          break;
        case "stopped":
        case "awaiting_approval":
          await condition(wake);
          break;
        default:
          requireValid(false);
      }
    }
  }
  /**
   * Every end of the run. Work goes on without the run only if it says itself that nothing of it can write any more and
   * that no turn may have shown a protected value (`safe`). A result that nobody cut short needs less (`whole`).
   * Both require proof that the host finished cleanup.
   */
  async function close(outcome?: wire.RunOutcome) {
    if (!fenced) await within(FENCE_MS, () => bump({ type: "fence_stop" }));
    if (fenced) await quota.afterFence();
    else if (quota.pending()) log.warn("Quota could not be stored because the attempt was not fenced", { runId });
    let safe = fenced && !handed && !unknown && !unread.length && told?.type !== PROTECTED_VALUE;
    // Nobody saw a turn to its end that was stopped. One that was lost was recovered, and the result is what followed.
    const whole = !handed && !unknown && !unread.some(({ stopped }) => stopped);
    // A failed call does not prove the reservation is uncommitted. Control takes back what an ended run still holds,
    // but only once its item has left the stage or ended with nothing outstanding.
    const replacing =
      outcome?.variant === "superseded" && outcome.cause === "failover_decided" && patched(PROFILE_WAITS);
    const reason = !outcome || outcome.variant === "cancelled" ? "interrupted" : "ended";
    const completed = outcome?.variant === "completed";
    const removed = await clearAndRelease(reason, {
      closing: true,
      replacing,
      waits: outcome?.variant !== "superseded",
    });
    if (cleanupFailed || (replacing && (!removed || (switching && (slot || quota.blockFailed()))))) safe = false;
    // Another run of the item would wait for the slot this one still holds. The end of the item or its stage frees it.
    if (slot && (cancelled ? cancelledAlone : !completed) && patched("release-after-cleanup")) safe = false;
    // Nobody can take an answer any more. A run that failed leaves its question open like one that ended.
    if (settings && pending.asks.length && patched("owner-question-close-v1")) {
      const asked = settings;
      await within(RECORDS_MS, () => boundaryIO.waits(asked, true));
    }
    if (!outcome) return { safe };

    const separate = patched(ISOLATE_SUMMARY);
    const decide = () => {
      if (told) return withProof(told, safe);
      if (cleanupFailed)
        return ApplicationFailure.nonRetryable("Host cleanup could not be confirmed", "run_end_unproven", outcome);
      if (slot && completed && (publishedPlan || start.delegation?.variant === "helper")) return unproven(outcome);
      if (!safe && (cancelled || outcome.variant !== "completed" || !whole)) return unproven(outcome);
    };
    const error = separate ? decide() : undefined;
    const records = within(RECORDS_MS, async () => {
      await boundaryIO.gates(false);
      const scan = await io.scanMailbox({ variant: "dead_run", ...base });
      for (const deliveryId of scan.pendingDeliveryIds) await io.redirect({ projectId, deliveryId, deadRunId: runId });
      if (!separate) await io.recordSummary({ ...base, outcome });
    });
    if (separate && !error)
      await Promise.all([records, within(SUMMARY_MS, () => io.recordSummary({ ...base, outcome }))]);
    else await records;
    return { safe, error: separate ? error : decide() };
  }
  const overdueFailure = () => ApplicationFailure.nonRetryable("The run had to end and didn't in time", "end_overdue");
  /** A run that has nothing left to hand in comes to its end in time, whatever it hangs on. */
  async function overdue(): Promise<never> {
    const ending = () =>
      leavingProvider || cancelled || told !== undefined || state.tag === "failed" || state.tag === "superseded";
    while (true) {
      await condition(ending);
      if (!(await condition(() => !ending(), END_MS))) throw overdueFailure();
    }
  }
  return CancellationScope.nonCancellable(async () => {
    noteCancel();
    const work = new CancellationScope({ cancellable: true });
    const ended = work.run(loop);
    let outcome: wire.RunOutcome;
    try {
      outcome = await Promise.race([ended, overdue()]);
    } catch (error) {
      if (!(error instanceof ActivityFailure || error instanceof ApplicationFailure)) throw error;
      work.cancel();
      await ended.catch(() => {});
      const { safe } = await close();
      if (told) throw withProof(told, safe);
      if (
        error instanceof ApplicationFailure &&
        (error.type === "quota_reset_too_far" ||
          error.type === "quota_retries_exhausted" ||
          error.type === "quota_unreadable")
      )
        throw withProof(error, safe);
      throw error;
    }
    const { error } = await close(outcome);
    if (error) throw error;
    return outcome;
  });
}

/** The same failure, which also says whether work may go on without the run. */
function withProof({ message, type, details }: ApplicationFailure, safe: boolean) {
  return ApplicationFailure.nonRetryable(message, type, details?.[0] ?? null, safe ? { safe } : {});
}

/** The run ended like this, but nobody may take from it that work can go on without the run. */
function unproven(outcome: wire.RunOutcome) {
  return ApplicationFailure.nonRetryable(
    "The run ended, but it isn't shown that it can't write any more and that no turn showed a protected value",
    "run_end_unproven",
    outcome,
  );
}
