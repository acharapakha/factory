import type * as wire from "@acharapakha/factory-contracts";
import type { AllSignals } from "@acharapakha/factory-contracts/temporal";
import * as runs from "@acharapakha/factory-domain-runs";
import {
  ActivityFailure,
  ApplicationFailure,
  CancellationScope,
  condition,
  isCancellation,
  uuid4,
  workflowInfo,
} from "@temporalio/workflow";
import { boundary, handlers, initial, type Pending } from "./boundary.ts";
import { continueAsNew, signalExternal } from "./generated/calls.ts";
import { closed, declaredCalls, failure, id, requireValid } from "./io.ts";
import { type Completion, Turn } from "./turn.ts";

type Selected = Extract<wire.ProfileChoice, { variant: "selected" }>;
type Resolved = Extract<wire.RuntimeResolution, { variant: "resolved" }>;
type Session = { hostId: string; receipt: wire.AssemblyReceipt; native: boolean; fence: wire.Fence; profile: Selected };
interface Continued {
  effectSeq: number;
  pending: Pending;
  settings: wire.SettingsSnapshotResult;
  session: Session;
}
type Cause = Pick<wire.RunTransitionRequest, "commandKey" | "causeRef" | "causation">;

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
        "provider",
        "profileId",
        "roleMode",
        "purpose",
        "predecessor",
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
      start.profileId,
      runtime.itemManifestRef,
      runtime.runtimeManifestRef,
      runtime.settingsSnapshotRef,
      runtime.compatibilityEvidenceRef,
    ].every(id) &&
      runtime.itemId === start.itemId &&
      runtime.traversalId === start.traversalId &&
      Number.isSafeInteger(runtime.selectionRevision) &&
      runtime.selectionRevision >= 0 &&
      typeof start.provider === "string" &&
      /^[a-z][a-z0-9_-]{0,63}$/.test(start.provider) &&
      ["default", "code", "web"].includes(start.roleMode) &&
      ["standard", "released_question", "check_in_validator"].includes(start.purpose) &&
      (start.predecessor === undefined ||
        (start.predecessor &&
          closed(start.predecessor, "runId", "reason") &&
          id(start.predecessor.runId) &&
          ["redirect", "failover", "revoke", "resume"].includes(start.predecessor.reason))),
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
  let state: runs.RunState = { runId, tag: carried ? "idle" : "requested" };
  let effectSeq = carried?.effectSeq ?? 0;
  const count = () => ++effectSeq;
  const pending = carried?.pending ?? initial(start);
  const io = declaredCalls(count);
  const boundaryIO = boundary(start, pending, io, count);
  let settings = carried?.settings;
  let session = carried?.session;
  let resumable: Session | undefined;
  let fence = session?.fence;
  let slot: wire.SlotRelease | undefined;
  let turn: Turn | undefined;
  let commits = 0,
    recoveries = 0;
  let resultRef: string | undefined;
  let successorRunId: wire.RunId | undefined;
  let polling: Extract<wire.ProfileChoice, { variant: "binding_exhausted" }> | undefined;
  let misses = 0;
  let execution: CancellationScope | undefined;
  let input = true;
  const enqueue = handlers(
    start,
    pending,
    () => state,
    () => execution?.cancel(),
  );
  CancellationScope.current().cancelRequested.catch(() => enqueue({ projectId, kind: "cancel", causeRef: runId }));
  const interrupted = () =>
    pending.commands.some((c) => !("successorRunId" in c) && (!("kind" in c) || c.kind !== "resume"));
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
    return value;
  }
  async function bump(event: runs.RunFenceEvent) {
    const request = { ...base, requestId: uuid4() };
    const next = await io.fenceAttempt(
      event.type === "fence_new_attempt"
        ? { ...request, variant: "new_attempt", attemptId: event.attemptId }
        : event.type === "fence_revoke"
          ? { ...request, variant: "fence", fenceReason: event.reason }
          : { ...request, variant: event.type === "successor_created" ? "successor" : "stop" },
    );
    if (fence) {
      const expected = runs.runFenceTransition({ tag: "live", fence }, event);
      requireValid(expected.ok && runs.isCurrent(expected.value.state.fence, next));
    }
    fence = next;
    return next;
  }
  function isAttemptId(value: string): value is wire.AttemptId {
    return id(value);
  }
  function attempt() {
    const attemptId = uuid4();
    requireValid(isAttemptId(attemptId));
    return bump({ type: "fence_new_attempt", attemptId });
  }
  async function release(reason: NonNullable<wire.SlotRelease["reason"]>) {
    if (!slot) return;
    await io.release({ ...slot, reason });
    slot = undefined;
  }
  async function teardown() {
    if (!session) return;
    const {
      hostId,
      fence,
      receipt: { sessionId },
    } = session;
    const removed = await io.teardown(hostId)({ ...base, assignmentId, fence, sessionId });
    requireValid(removed.sessionId === sessionId);
    session = undefined;
  }
  async function read(key: wire.ReadTurnRequest) {
    const committed = await io.readTurn(key);
    requireValid(settings);
    commits++;
    pending.asks.push(...committed.askIds);
    resultRef = committed.resultRef;
    await boundaryIO.close(key.logicalTurn);
    await boundaryIO.observe(settings, false, committed);
    return committed;
  }
  async function abandon(event: wire.TurnAbandonEvent) {
    requireValid(turn);
    const { turn: logicalTurn, fence } = turn.state;
    const disposition = await io.abandonTurn({ logicalTurn, fence, event });
    if (disposition.variant === "already_committed")
      await read({ logicalTurn, checkpointId: disposition.checkpointId });
    else {
      requireValid(
        disposition.event === event &&
          runs.logicalTurnTransition({ tag: "reserved", turn: logicalTurn, fence }, { type: event }).ok,
      );
      await boundaryIO.close(logicalTurn);
    }
    turn = undefined;
    return disposition;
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
    if (event.type === "stop_authorized" && cause.commandKey && session?.native) resumable = session;
    if (event.type === "run_fenced") {
      resumable = undefined;
      await bump({ type: "fence_revoke", reason: event.reason });
    }
    if (event.type === "stop_authorized" || event.type === "run_cancelled") await bump({ type: "fence_stop" });
    if (event.type === "successor_started") await bump({ type: "successor_created" });
    for (const effect of next.value.effects) {
      switch (effect.type) {
        case "release_turn_slot":
          await release(
            event.type === "turn_limit"
              ? "limit"
              : event.type === "turn_abandoned"
                ? "turn_abandoned"
                : state.tag === "cancelled" || state.tag === "stopped"
                  ? "interrupted"
                  : "wait",
          );
          break;
        case "withdraw_slot_request":
          await release("interrupted");
          break;
        case "interrupt_turn": {
          if (!turn) break;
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

  async function select(current: wire.Fence) {
    const resolution = await io.resolveRuntime({
      ...scope,
      boundary: "session",
      itemManifestRef: stageRuntime.itemManifestRef,
    });
    if (resolution.variant === "parked") return { resolution };
    const choice = await io.chooseProfile({
      ...scope,
      fence: current,
      runtimeManifestRef: resolution.runtimeManifestRef,
      selectionRevision: resolution.selectionRevision,
    });
    return { resolution, choice };
  }
  async function admit(current: wire.Fence, profile: Selected) {
    const { provider, providerAccountRef, profileId } = profile;
    const quota = await io.quotaState({ provider, providerAccountRef });
    requireValid(quota.provider === provider && quota.providerAccountRef === providerAccountRef);
    const requestId = uuid4();
    slot = { ...base, requestId, fence: current };
    while (!interrupted()) {
      const answer = await io.admit({ ...base, requestId, assignmentId, fence: current, profileId });
      if (answer.variant === "granted") {
        slot = { ...slot, reservationIds: answer.reservationIds, generation: answer.generation };
        requireValid(!session || session.hostId === answer.hostId);
        return answer.hostId;
      }
      if (answer.variant === "binding_exhausted") {
        polling = { ...answer, provider, skipped: [] };
        await release("limit");
        return;
      }
      await condition(interrupted, "5s");
    }
  }
  async function provision(
    current: wire.Fence,
    profile: Selected,
    resolution: Resolved,
    hostId: string,
    resume?: wire.AssemblyReceipt,
  ) {
    const receipt = await io.recordAssembly({
      ...scope,
      fence: current,
      provider: profile.provider,
      profileId: profile.profileId,
      roleMode: start.roleMode,
      purpose: start.purpose,
      runtimeManifestRef: resolution.runtimeManifestRef,
      selectionRevision: resolution.selectionRevision,
      sessionId: resume?.sessionId ?? uuid4(),
      ...(resume ? { resumeFromDigest: resume.assemblyDigest } : {}),
    });
    if ("refused" in receipt)
      return receipt.errors.some((e) => e.variant === "auth_isolation_unsupported")
        ? "auth_isolation_unsupported"
        : "provision_failed";
    if (interrupted()) return;
    session = { hostId, receipt, profile, fence: current, native: false };
    let result: wire.ProvisionDisposition;
    try {
      result = await io.provision(hostId)(receipt);
    } catch (error) {
      const cause = failure(error);
      if (cause instanceof ApplicationFailure && cause.type?.toLowerCase() === "auth_isolation_unsupported")
        return "auth_isolation_unsupported";
      throw error;
    }
    if (result.variant !== "ready") return result.variant;
    if (interrupted()) return;
    session.native = result.nativeResume === true;
    await io.bindRunToken({
      projectId,
      fence: current,
      assemblyDigest: receipt.assemblyDigest,
      tokenHash: result.tokenHash,
    });
    return "sandbox_ready";
  }
  async function setup(resume?: Cause) {
    const snapshotValue = await snapshot("next_session");
    while (!interrupted()) {
      const current = await attempt();
      try {
        const { resolution, choice } = await select(current);
        if (
          choice?.variant !== "selected" ||
          choice.provider !== start.provider ||
          choice.profileId !== start.profileId
        ) {
          if (resume) return move({ type: "resume_explicit", providerEligible: false }, resume);
          if (choice?.variant === "binding_exhausted" && state.tag === "requested") {
            polling = choice;
            return move({ type: "binding_exhausted" });
          }
          return move(
            { type: "stop_authorized" },
            resolution.variant === "parked" ? { causeRef: resolution.evidenceRef } : undefined,
          );
        }
        requireValid(resolution.variant === "resolved");
        const hostId = await admit(current, choice);
        if (interrupted()) return;
        if (!hostId) {
          if (state.tag === "provisioning") return move({ type: "provision_failed" });
          if (resume) return move({ type: "resume_explicit", providerEligible: false }, resume);
          return move({ type: "binding_exhausted" });
        }
        if (state.tag === "requested") await move({ type: "slots_granted" });
        if (interrupted()) return;
        const resumeFrom =
          resume &&
          resumable?.hostId === hostId &&
          snapshotValue.values["pack.runs.resume_policy"] === "resume_same_session"
            ? resumable.receipt
            : undefined;
        const result = await provision(current, choice, resolution, hostId, resumeFrom);
        resumable = undefined;
        if (!result || interrupted()) return;
        if (resume) {
          await release("wait");
          return move({ type: "resume_explicit", providerEligible: result === "sandbox_ready" }, resume);
        }
        return move({ type: result });
      } catch (error) {
        const cause = failure(error);
        if (!(cause instanceof ApplicationFailure && cause.type === "stale_revision")) throw error;
        await release("interrupted");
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

  async function commit(result: Completion) {
    requireValid(turn?.batchId && fence);
    const { turn: logicalTurn } = turn.state;
    const { journalRef, journalDigest } = result;
    const prepared = await io.prepareCommit({ logicalTurn, fence, batchId: turn.batchId, journalRef, journalDigest });
    if (interrupted()) return;
    // No cancellation scope or competing abandon can enter this section.
    let stored: wire.TurnDisposition;
    try {
      stored = await io.commitTurn(prepared);
    } catch (error) {
      const cause = failure(error);
      if (cause instanceof ApplicationFailure && cause.type === "attempt_superseded" && interrupted()) return;
      throw error;
    }
    requireValid(
      stored.checkpointId === prepared.checkpointId &&
        stored.logicalTurn.projectId === projectId &&
        stored.logicalTurn.assignmentId === assignmentId &&
        stored.logicalTurn.logicalTurnSeq === logicalTurn.logicalTurnSeq,
    );
    const logical = runs.logicalTurnTransition(
      { tag: "reserved", turn: logicalTurn, fence: turn.state.fence },
      { type: "commit", fence: stored.committedFence, current: { tag: "live", fence }, digest: journalDigest },
    );
    requireValid(logical.ok && logical.value.state.tag === "committed");
    const outcome = result.turnOutcome;
    turn.step({ type: "turn_committed", outcome });
    turn = undefined;
    await move({ type: "turn_committed", outcome }, { causeRef: stored.checkpointId });
    const committed = await read({ logicalTurn, checkpointId: stored.checkpointId });
    requireValid((outcome === "result") === (committed.resultRef !== undefined));
    input = true;
    recoveries = 0;
  }

  async function limit(result: Extract<wire.TurnExecutionResult, { variant: "limit_hit" }>) {
    requireValid(turn && session);
    const { profile, hostId } = session;
    polling = {
      variant: "binding_exhausted",
      hostId,
      provider: profile.provider,
      providerAccountRef: profile.providerAccountRef,
      skipped: [],
      ...(result.resetsAt ? { resetsAt: result.resetsAt } : {}),
    };
    turn.step({ type: "policy_wait_reset" });
    const handoff = turn.state;
    requireValid(handoff.tag === "suspended_handoff");
    await move({ type: "turn_limit", handoff });
  }

  async function recover() {
    requireValid(session && turn && settings);
    if (++recoveries > settings.values["run.max_recoveries"]) {
      turn.step({ type: "recovery_exhausted" });
      return move({ type: "recovery_exhausted" });
    }
    const previous = turn;
    const { turn: logicalTurn, fence: priorFence } = turn.state;
    const { hostId, receipt, native } = session;
    const current = await attempt();
    const journal = await io.readJournal(hostId)({
      ...base,
      logicalTurn,
      originalAttemptId: priorFence.attemptId,
      fence: current,
    });
    if (interrupted()) return;
    if (journal.variant === "found") {
      requireValid(runs.isCurrent(priorFence, journal.fence) && journal.batchId === turn.batchId);
      const ingestion = await io.ingestJournal(base);
      if (
        ingestion.projectId !== projectId ||
        (ingestion.runId !== undefined && ingestion.runId !== runId) ||
        ingestion.status !== "complete" ||
        ingestion.entries.some((e) => e.variant !== "committed")
      )
        return move({ type: "recovery_exhausted" });
      if (journal.result?.quotaObservation) await io.observe(journal.result.quotaObservation);
      if (journal.phase === "limit_hit") {
        requireValid(journal.result?.variant === "limit_hit");
        turn.step({ type: "journal_limit", turn: logicalTurn, fence: priorFence });
        return limit(journal.result);
      }
    }
    const sealed = journal.variant === "found" && journal.phase === "completed";
    const resumable =
      native &&
      settings.values["pack.runs.resume_policy"] === "resume_same_session" &&
      (journal.variant === "missing" || !!journal.resumeRef);
    const row = { tag: "reserved", turn: logicalTurn, fence: priorFence } as const;
    const plan = runs.recoveryPlan(
      journal.variant === "missing"
        ? { status: "missing" }
        : { status: sealed ? "completed" : "started", turn: journal.logicalTurn },
      {
        current: { tag: "live", fence: current },
        predecessorId: null,
        bump: "new_attempt",
        native: resumable ? "resumable" : "gone",
      },
      row,
      { nativeResumeAcrossRuns: false },
    );
    requireValid(plan.ok);
    const { action } = plan.value;
    requireValid(action !== "committed");
    const continuation = plan.value.continuation;
    requireValid(
      continuation === "fresh_rehydration" ||
        continuation === "adopt_native_resume" ||
        continuation === "adopt_completed_journal",
    );
    const { resolution, choice } = await select(current);
    if (interrupted()) return;
    if (
      resolution.variant !== "resolved" ||
      choice?.variant !== "selected" ||
      choice.provider !== start.provider ||
      choice.profileId !== start.profileId
    )
      return move({ type: "failover_decided" });
    if (continuation === "fresh_rehydration") {
      const disposition = await abandon(continuation);
      if (disposition.variant === "already_committed") return move({ type: "stop_authorized" });
    } else {
      const adopted = runs.logicalTurnTransition(row, { type: continuation, fence: current });
      requireValid(adopted.ok);
    }
    await teardown();
    const ready = await provision(
      current,
      choice,
      resolution,
      hostId,
      continuation === "fresh_rehydration" ? undefined : receipt,
    );
    if (interrupted()) return;
    if (ready !== "sandbox_ready") return move({ type: "recovery_exhausted" });
    const adoption =
      continuation === "fresh_rehydration"
        ? undefined
        : continuation === "adopt_native_resume"
          ? ({ variant: continuation, turn: logicalTurn, priorFence } as const)
          : journal.variant === "found"
            ? ({ variant: continuation, turn: logicalTurn, priorFence, journalDigest: journal.digest } as const)
            : undefined;
    const reserved = await reserve(current, adoption);
    turn = previous;
    turn.step({ type: "attempt_replaced", turn: reserved, fence: current, continuation });
    if (continuation === "fresh_rehydration") {
      delete turn.batchId;
      delete turn.objectiveRef;
    }
    turn.adopted = continuation === "adopt_native_resume";
    await move({ type: "attempt_started", turn: reserved, providerEligible: true });
    if (continuation === "adopt_completed_journal") {
      requireValid(journal.variant === "found" && journal.result?.variant === "completed");
      if (!interrupted()) await commit(journal.result);
    }
  }

  async function execute() {
    requireValid(turn && settings && session);
    // An offer can expire or be withdrawn while the slot or binding is pending.
    const withdrawn = () =>
      pending.collection !== undefined &&
      (!pending.offer ||
        Date.parse(pending.offer.collectUntil) <= Date.now() ||
        pending.gates.some((g) => g.triggerId === pending.collection && g.variant !== "offer"));
    const invocation = await turn.present(io, () => interrupted() || withdrawn());
    if (interrupted()) return;
    if (!invocation) {
      turn.step({ type: "inbox_empty", objectiveWaiting: pending.asks.length > 0 });
      const waitingFor = turn.state.tag === "awaiting_input_handoff";
      input = withdrawn();
      const disposition = await abandon("nothing_presented");
      if (disposition.variant === "already_committed")
        return move({
          type: "turn_committed",
          outcome: resultRef ? "result" : pending.asks.length ? "waiting_for" : "continue",
        });
      return move({ type: "turn_abandoned", waitingFor });
    }
    await boundaryIO.observe(settings, true);
    if (interrupted()) return;
    let result: wire.TurnExecutionResult;
    execution = new CancellationScope({ cancellable: true });
    try {
      const run = io.runTurn(session.hostId);
      let done = false;
      const invocationResult = execution
        .run(() => run(invocation))
        .then(
          (value) => {
            done = true;
            return { value };
          },
          (error: unknown) => {
            done = true;
            return { error };
          },
        );
      if (pending.deadline !== undefined && !(await condition(() => done, Math.max(1, pending.deadline - Date.now()))))
        await boundaryIO.observe(settings, true);
      const settled = await invocationResult;
      if ("error" in settled) throw settled.error;
      result = settled.value;
    } catch (error) {
      if (interrupted() && isCancellation(error)) return;
      const loss = turn.lose(error);
      await move({ type: "turn_lost" });
      if (loss.failoverCause && !interrupted()) {
        turn.step({ type: loss.failoverCause });
        await move({ type: "failover_decided" });
      }
      return;
    } finally {
      execution = undefined;
    }
    if (interrupted()) return;
    turn.step({ type: "adapter_turn_started" });
    if (result.quotaObservation) await io.observe(result.quotaObservation);
    if (result.variant === "limit_hit") {
      turn.step({ type: "adapter_turn_limit" });
      return limit(result);
    }
    turn.step({ type: "adapter_turn_completed" });
    await commit(result);
  }

  async function suspended() {
    requireValid(polling);
    const { hostId, provider, providerAccountRef } = polling;
    const now = () => {
      const t = runs.parseWireInstant(new Date().toISOString());
      requireValid(t !== null);
      return t;
    };
    const delay = runs.profileRetryDelayMs(polling, { now }, misses++);
    if (await condition(wake, delay)) return;
    const reading = await io.pollQuota(hostId)({ projectId, provider, providerAccountRef });
    await io.observe(reading);
    const quota = await io.quotaState({ provider, providerAccountRef });
    requireValid(quota.provider === provider && quota.providerAccountRef === providerAccountRef);
    if (quota.freshness !== "fresh" || quota.availability !== "available") return;
    misses = 0;
    if (turn && session) {
      if (!session.native) return move({ type: "failover_decided" });
      const current = await attempt();
      const { resolution, choice } = await select(current);
      if (
        resolution.variant !== "resolved" ||
        choice?.variant !== "selected" ||
        choice.provider !== start.provider ||
        choice.profileId !== start.profileId
      )
        return move({ type: "failover_decided" });
      const receipt = session.receipt;
      if (interrupted()) return;
      const granted = await admit(current, choice);
      if (interrupted() || !granted) return;
      await teardown();
      if ((await provision(current, choice, resolution, hostId, receipt)) !== "sandbox_ready") {
        if (!interrupted()) await move({ type: "failover_decided" });
        return;
      }
    }
    if (!interrupted()) await move({ type: "quota_reset" });
  }

  async function admission() {
    requireValid(session);
    const { fence, profile } = session;
    const hostId = slot?.reservationIds ? session.hostId : await admit(fence, profile);
    if (interrupted()) return;
    if (!hostId) return move({ type: "binding_exhausted" });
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
    } else if (pending.offer) {
      pending.collection = pending.offer.triggerId;
      turn.objectiveRef = pending.offer.offerRef;
    } else {
      const advice = pending.advice.shift();
      if (advice) turn.objectiveRef = advice;
    }
    pending.mailbox = false;
    await move({ type: "turn_reserved", turn: reserved });
  }

  async function command(c: Pending["commands"][number]) {
    if ("successorRunId" in c) {
      successorRunId = c.successorRunId;
      await move({ type: "successor_started" }, { causeRef: successorRunId });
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
        input = true;
        await setup(source);
      } else await move({ type: "resume_explicit", providerEligible: false }, source);
      return;
    }
    await move({ type: c.kind === "stop" ? "stop_authorized" : "run_cancelled" }, source);
  }

  async function finish(outcome: wire.RunOutcome) {
    await release("ended");
    await teardown();
    await boundaryIO.gates(false);
    const scan = await io.scanMailbox({ variant: "dead_run", ...base });
    for (const deliveryId of scan.pendingDeliveryIds) await io.redirect({ projectId, deliveryId, deadRunId: runId });
    await io.recordSummary({ ...base, outcome });
    return outcome;
  }

  async function loop(): Promise<wire.RunOutcome> {
    while (true) {
      switch (state.tag) {
        case "completed":
          requireValid(resultRef);
          return finish({ variant: "completed", runId, resultRef });
        case "cancelled":
          return finish({ variant: "cancelled", runId });
        case "failed":
          return finish({ variant: "failed", runId, cause: state.reason });
        case "superseded":
          return finish(
            successorRunId
              ? { variant: "superseded", runId, cause: "successor_started", successorRunId }
              : { variant: "superseded", runId, cause: "failover_decided" },
          );
      }
      if (state.tag === "stopped") {
        await release("interrupted");
        await teardown();
      }
      const next = pending.commands.shift();
      if (next) {
        await command(next);
        continue;
      }
      if (pending.dirty) await snapshot("next_turn");
      switch (state.tag) {
        case "requested":
          await setup();
          break;
        case "idle": {
          requireValid(settings && session);
          await boundaryIO.gates(!resultRef);
          if (resultRef) {
            await move({ type: "task_result_submitted" }, { causeRef: resultRef });
            break;
          }
          if (commits >= settings.values["run.turns_per_history"]) {
            return continueAsNew(start, { session, settings, pending, effectSeq } satisfies Continued);
          }
          if ((pending.due.length && !pending.offer) || (!input && !pending.mailbox)) {
            await condition(() => wake() || pending.gates.length > 0 || (!pending.due.length && pending.mailbox));
            break;
          }
          await snapshot("next_turn");
          if (!wake() && !pending.gates.length)
            await move({
              type: "admit_requested",
              inputAvailable: input || pending.mailbox,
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
        case "awaiting_input": {
          requireValid(settings);
          const { deadline, expired } = await boundaryIO.waits(settings);
          if (!pending.asks.length) {
            await move({ type: expired ? "ask_no_answer" : "input_available" });
            input = true;
            break;
          }
          const ready = () => wake() || pending.mailbox || pending.spawns.some((i) => pending.asks.includes(i.askId));
          if (deadline === undefined) await condition(ready);
          else await condition(ready, Math.max(1, deadline - Date.now()));
          break;
        }
        case "stopped":
        case "awaiting_approval":
          await condition(wake);
          break;
        default:
          requireValid(false);
      }
    }
  }
  return CancellationScope.nonCancellable(async () => {
    try {
      return await loop();
    } catch (error) {
      // A failed call does not prove the reservation is uncommitted. Leave it for reconciliation.
      if (error instanceof ActivityFailure || error instanceof ApplicationFailure) {
        await release("interrupted");
        await teardown();
      }
      throw error;
    }
  });
}
