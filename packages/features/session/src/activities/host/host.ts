import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  type AssemblyReceipt,
  implementActivity,
  type ProvisionDisposition,
  type TurnExecution,
  type TurnHandoffs,
  validateQuotaObservation,
  validateUntrustedReproduction,
} from "@acharapakha/factory-contracts";
import { digestBytes, readStageResult, verifyTurnContent } from "@acharapakha/factory-contracts/digest";
import { isCurrent } from "@acharapakha/factory-domain/runs";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { asyncLocalStorage, CancelledFailure } from "@temporalio/activity";
import { quoteHandoffs } from "../../handoff.ts";
import { agentFiles, type HostAgent, type HostContainer } from "./agent-comparison.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { reportCause } from "./check-cause.ts";
import { attemptPath, type Resources, recover, retryCleanup } from "./cleanup.ts";
import { execute, interrupted, RuntimeLoss, WORKSPACE_TOOLS } from "./execute.ts";
import { failed, failure, kindOf, lossOf } from "./failures.ts";
import { finish, keepCommitInstruction, keepMirror } from "./finish.ts";
import { freshStarts } from "./fresh-start.ts";
import { journal, readJournal } from "./journal.ts";
import { noting, roundDesign } from "./lean-look.ts";
import { liveOutput } from "./live-output.ts";
import { removeMirrors } from "./mirrors.ts";
import { observations } from "./observer.ts";
import { type Checks, type PreparationStep, type Prepared, prepare } from "./prepare.ts";
import { hash, interruption, privateParent, Refusal, read, replace, requireHost } from "./private.ts";
import { checks } from "./probe.ts";
import { forgetConversation, sameTicket } from "./unfinished.ts";
import { attemptUsage, recoverUsage } from "./used.ts";

/** What a turn may take when no activity limits it. */
const TURN_MS = 2 * 60 * 60_000;
/** Kept free at the end of a turn to seal what the writer has finished. */
const SEAL_MS = 5 * 60_000;
/** How long a reproduction waits for a place. A refusal ends its ticket, so it isn't given at once. */
const PLACE_MS = 10 * 60_000;

function queue() {
  let tail = Promise.resolve();
  return function serial<T>(work: () => Promise<T>) {
    const next = tail.then(work);
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  };
}

class Run {
  readonly serial = queue();
  queued = 0;
  active?: Prepared;
  pending?: Resources;
  executing?: AbortController;
  /** Teardowns that wait or run. Another run may then wait for this one's place. */
  teardowns = 0;
  /** Settles once the running turn has its last record, before it is cleared away. */
  recorded?: Promise<void>;
}

export async function createSessionHost(options: SessionHostOptions) {
  const host = { ...options };
  const { root, maxSessions = 1 } = host;
  const observe = host.observer && observations(host.observer);
  const fresh = freshStarts(host);
  const runs = new Map<string, Run>();
  /** Why the push refused the last commits of a run, for its next attempt. A restart loses it, like the note of a stall. */
  const refusals = new Map<string, string>();
  let stopping = false;
  const occupied = new Set<Run>();
  const reproductions = queue();
  /** A reproduction takes a place like a session. It has no run, and it ends by itself. */
  let reproducing: PromiseWithResolvers<void> | undefined;
  /** All profiles are checked in the same folder. */
  const checkProgram = queue();

  // An absent teardown must serialize with a delayed provision too. Drop idle queues after the last caller.
  function inRun<T>(runId: string, work: (run: Run) => Promise<T>) {
    const run = runs.get(runId) ?? new Run();
    runs.set(runId, run);
    run.queued++;
    return run.serial(async () => {
      try {
        return await work(run);
      } finally {
        run.queued--;
        if (!run.active && !run.pending) {
          occupied.delete(run);
          if (!run.queued) runs.delete(runId);
        }
      }
    });
  }
  const tools = [...host.factoryTools.map((name) => `mcp__factory__${name}`), ...WORKSPACE_TOOLS];
  const checkFolder = join(tmpdir(), `factory-check-${hash(root).slice(7)}`);
  try {
    requireHost(/^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/.test(host.hostId), "invalid_host_id");
    await privateParent(root);
    requireHost(Number.isSafeInteger(maxSessions) && maxSessions > 0, "invalid_session_limit");
    if (!host.held) await recover(host);
  } catch {
    throw failure("host_recovery_failed");
  }
  // Checks and native sessions belong to one profile. The check folder is shared by all profiles.
  const profiles = new Map<string, Checks>();
  for (const [profileId, { provider, providerAccountRef, model, effort }] of Object.entries(host.profiles)) {
    try {
      const runtime = host.createRuntime({
        provider,
        profile: { model, effort },
        providerAccountRef,
        tools,
        checkFolder,
        onHostTool: () => profiles.get(profileId)?.withdraw(),
        runToken: async (fence, signal) => {
          const { active, executing } = runs.get(fence.runId) ?? {};
          requireHost(active?.check.profileId === profileId && executing, "token_unbound");
          return active.runToken(fence, AbortSignal.any([signal, executing.signal]));
        },
      });
      profiles.set(profileId, checks(host, profileId, runtime, tools));
    } catch (error) {
      reportCause(
        host.report,
        provider,
        provider === "agy" || error instanceof RuntimeFault ? "check_failed" : "program_unusable",
        error,
      );
    }
  }
  if ([...profiles.values()].some((profile) => profile.probe)) {
    try {
      await privateParent(checkFolder);
      await rm(checkFolder, { recursive: true });
      await privateParent(checkFolder);
    } catch {
      throw failure("host_recovery_failed");
    }
  }
  const {
    retry: retryUsage,
    send,
    closed: usageClosed,
  } = await recoverUsage(host, async (profileId, checkpoint) =>
    profiles.get(profileId)?.runtime.readUsage?.(checkpoint),
  );
  const resumable = ({ receipt: { sessionId }, check }: Prepared) =>
    check.sessions?.refs.has(sessionId) && { resumeRef: sessionId };
  async function cleanup(run: Run, resources: Resources) {
    delete run.active;
    run.pending = resources;
    const errors = await resources.cleanup();
    if (!errors.length) delete run.pending;
    return errors;
  }
  async function finishCleanup(run: Run) {
    if (!run.pending) return;
    await retryCleanup(run.pending);
    delete run.pending;
  }
  async function provision(run: Run, receipt: AssemblyReceipt): Promise<ProvisionDisposition> {
    const { active } = run;
    let step: PreparationStep = active ? "program" : "place";
    try {
      if (active) {
        requireHost(isCurrent(active.receipt, receipt), "attempt_superseded");
        requireHost(isDeepStrictEqual(active.receipt, receipt), "receipt_conflict");
        await active.check.passed(active.pins);
        return active.ready;
      }
      await finishCleanup(run);
      const full = () => !occupied.has(run) && occupied.size + (reproducing ? 1 : 0) >= maxSessions;
      let left: unknown;
      // Wait for a session that is ending. A failed cleanup still takes a place, so try it again.
      // Only a run without a place waits, and only for one that has a place, so two can't wait for each other.
      for (const [id, other] of runs) {
        if (!full()) break;
        if (!occupied.has(other) || !(other.pending || other.teardowns || other.executing?.signal.aborted)) continue;
        try {
          await inRun(id, finishCleanup);
        } catch (error) {
          left = error;
        }
      }
      while (full() && reproducing) await reproducing.promise;
      if (left && full()) throw left;
      requireHost(!full(), "host_busy");
      occupied.add(run);
      run.active = await prepare(
        host,
        profiles,
        receipt,
        fresh,
        (resources) => cleanup(run, resources),
        (next) => {
          step = next;
        },
      );
      return run.active.ready;
    } catch (error) {
      if (active && (await active.resources.programFailed(error))) await cleanup(run, active.resources);
      const answer = failed(error, step);
      const kind = error instanceof Refusal ? answer.failingCheck : kindOf(error);
      host.report("preparation_failed", `Run ${receipt.runId}. The kind of failure: ${kind}. The step: ${step}`);
      return answer;
    }
  }
  async function runTurn(
    run: Run,
    request: TurnExecution,
    record: ReturnType<typeof journal>,
    usage: ReturnType<typeof attemptUsage>,
    activitySignal: AbortSignal | undefined,
    /** When the checks of a finished commit and the writer's second go have to end. */
    extraUntil: number,
  ) {
    const p = run.active;
    const end = Promise.withResolvers<void>();
    run.recorded = end.promise;
    const controller = new AbortController();
    const stop = activitySignal ? AbortSignal.any([controller.signal, activitySignal]) : controller.signal;
    /** The program may have got the turn. */
    let started = false;
    let unsent = false;
    let owned = false;
    /** The handoffs of short questions that are still to come. Each takes half a minute at most. */
    const handIns: Promise<void>[] = [];
    let endTrace: ((failed: boolean) => void) | undefined;
    async function sealed() {
      // A record without a result, or one that can't be read, doesn't show that nothing was sent.
      started = true;
      const previous = await record.load();
      started = !!previous;
      requireHost(!previous || previous.result, "turn_lost");
      return previous?.result;
    }
    try {
      const { logicalTurn, fence } = request;
      if (!p) {
        requireHost(logicalTurn.projectId === host.projectId, "receipt_mismatch");
        const result = await sealed();
        requireHost(result, "turn_lost");
        const authorized = await host.readTurn(structuredClone(request));
        requireHost(isDeepStrictEqual(authorized.execution, request), "attempt_superseded");
        return result;
      }
      requireHost(isCurrent(p.receipt, fence), "attempt_superseded");
      requireHost(
        p.receipt.projectId === logicalTurn.projectId && p.receipt.assignmentId === logicalTurn.assignmentId,
        "receipt_mismatch",
      );
      owned = true;
      run.executing = controller;
      const signal = AbortSignal.any([stop, p.exposed]);
      interrupted(signal);
      await p.bound(fence, signal);
      const previous = await sealed();
      if (previous) return previous;
      const stored = await host.readTurn(structuredClone(request));
      requireHost(isDeepStrictEqual(stored.execution, request), "reservation_mismatch");
      const text = verifyTurnContent(request, stored.content);
      requireHost(text, "turn_content_mismatch");
      await record.write("started");
      started = true;
      await p.bound(fence, signal);
      if (p.resources.state === "binding_token") p.resources.move("bound");
      p.resources.move("start");
      endTrace = p.resources.trace((tracing) =>
        tracing.start({ logicalTurn: { ...logicalTurn }, fence: { ...fence } }, p.receipt.provider, p.content.model),
      );
      const live = liveOutput(p.output, host.fragmentedText?.(p.receipt.provider));
      const left = text.handoffs ?? [];
      // Read each time, so a handoff whose text was removed meanwhile is not shown.
      async function earlierHandoffs() {
        if (!left.length) return undefined;
        try {
          const handoffIds = left.map(({ handoffId }) => handoffId);
          return quoteHandoffs(left, await host.handoffs({ execution: request, handoffIds }), !!p?.content.review);
        } catch {
          host.report("handoffs_unavailable");
          return p?.content.review
            ? `Earlier handoffs could not be read. The owner can look them up in the item's handoff history by ID: ${JSON.stringify(left.map(({ handoffId }) => handoffId))}.`
            : "The handoffs of earlier runs could not be read. Go on without them.";
        }
      }
      p.tools.beginTurn();
      const questions: TurnHandoffs["questions"] = [];
      const start = p.content.workspace?.start;
      const keepCommit = text.reviewReturnWithOwnerInput && p.content.writer && start && start.adoptable === undefined;
      const withHandoffs = async () =>
        [text.objective, await earlierHandoffs(), keepCommit && keepCommitInstruction].filter(Boolean).join("\n\n");
      const decision = await roundDesign(
        noting(host, p, request, questions, handIns, "decision", signal),
        p,
        request,
        withHandoffs,
        signal,
      );
      p.designPending = false;
      interrupted(signal);
      const objective = hash(text.objective);
      if (p.rounds && !p.restart && !p.replacementReason && !p.check.sessions?.refs.has(p.receipt.sessionId)) {
        const previousRound = await p.rounds.claim(request);
        p.restart = previousRound.conversation;
        p.replacementReason =
          previousRound.reason ??
          (!previousRound.conversation && (p.content.roundHistory || p.content.review?.previousMirror)
            ? "missing"
            : undefined);
      }
      if (!p.restart?.roundInputs && sameTicket(p.restart, objective, text.ticketDigest)) {
        requireHost(await usageClosed, "usage_checkpoint_close_failed");
        interrupted(signal);
      }
      // Only now, since an owner can have removed a handoff during the design.
      const extended = [await withHandoffs(), decision, refusals.get(fence.runId)].filter(Boolean).join("\n\n");
      const withDecision = { ...text, objective: extended };
      const first = await execute(host, p, request, withDecision, objective, signal, usage, observe, live, () => {
        unsent = true;
      });
      // A call can outlive the program that made it, and what its output shows decides about the turn.
      if (first.end.type === "turn.limit") {
        reportCause(host.report, p.check.provider, "plan_limit");
        await p.rounds?.lost(request, "quota");
      }
      await p.tools.endCalls();
      interrupted(signal);
      const extra = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, extraUntil - Date.now()))]);
      async function allowance() {
        try {
          const used = usage.known();
          return await host.allowance({ execution: request, ...(used && { used }) });
        } catch {
          return "spend_unknown";
        }
      }
      class YieldedForRemark extends Error {
        readonly events: Awaited<ReturnType<typeof execute>>;

        constructor(events: Awaited<ReturnType<typeof execute>>) {
          super("The writer yielded for an owner remark");
          this.events = events;
        }
      }
      async function again(note: string) {
        requireHost(p && text, "turn_lost");
        const extraObjective = [await withHandoffs(), decision, note].filter(Boolean).join("\n\n");
        try {
          const input = { ...request, possiblySeen: true };
          const second = await execute(
            host,
            p,
            input,
            { ...text, objective: extraObjective },
            objective,
            extra,
            usage,
            observe,
            live,
            () => {},
          );
          if (second.yieldedForRemark && second.end.type === "turn.completed") throw new YieldedForRemark(second);
          return second;
        } catch (error) {
          // The work is finished without it. Only what forbids any result still ends the turn.
          if (
            error instanceof YieldedForRemark ||
            (error instanceof RuntimeLoss ? error.message === "host_tool_answered" : !extra.aborted)
          )
            throw error;
          host.report("second_go_failed");
          return undefined;
        } finally {
          await p.tools.endCalls();
          interrupted(signal);
        }
      }
      const finishTurn = (events: Awaited<ReturnType<typeof execute>>) =>
        finish(
          noting(p.resources.host, p, request, questions, handIns, "question", signal),
          p,
          request,
          record.journalId,
          events,
          text.objective,
          extra,
          again,
          allowance,
          signal,
          text.reviewReturnWithOwnerInput,
        );
      const {
        result,
        sealed: files,
        final,
        preserveWork,
        handoff,
      } = await finishTurn(first).catch((error: unknown) => {
        if (error instanceof YieldedForRemark) return finishTurn(error.events);
        throw error;
      });
      interrupted(signal);
      if (files.summaryDigest) await keepMirror(p.resources, record.journalId);
      if (final && !preserveWork && p.resources.plan.work)
        await p.resources.saveWork({ ...p.resources.plan.work, finalJournal: record.journalId });
      await Promise.all(handIns);
      const handoffs = { programStart: p.programStart, ...(handoff && { handoff }), questions };
      const completed =
        final && result.variant === "completed" && !p.resources.plan.work?.unread ? p.completedConversation : undefined;
      const rounds = p.rounds;
      await record.write(
        result.variant,
        { result, ...resumable(p) },
        { ...files, handoffs },
        completed && rounds ? (seal) => rounds.save(request, seal, completed) : undefined,
      );
      refusals.delete(fence.runId);
      p.resources.trace(() => endTrace?.(false));
      endTrace = undefined;
      end.resolve();
      // What fails here is reported, and the next provision or teardown tries again.
      if (final) {
        await p.resources.step("conversation_remove_failed", () => forgetConversation(host, fence.runId));
        await cleanup(run, p.resources);
      } else p.resources.move("finish");
      return result;
    } catch (error) {
      p?.resources.trace(() => endTrace?.(true));
      if (owned && p) await p.tools.endCalls();
      await Promise.all(handIns);
      if (p && error instanceof RuntimeLoss) reportCause(host.report, p.check.provider, undefined, error.message);
      let loss = lossOf(error, started && !unsent);
      if (loss.reason === "protected_path" && error instanceof Refusal && typeof error.cause === "string") {
        refusals.set(request.fence.runId, error.cause);
        // A cancelled run may never return for it.
        const oldest = refusals.keys().next().value;
        if (refusals.size > 8 && oldest !== undefined) refusals.delete(oldest);
      }
      const stall = loss.reason === "progress_silent" || loss.reason === "progress_loop" ? loss.reason : undefined;
      if (owned && p) {
        if (loss.reason === "conversation_too_long") await p.rounds?.lost(request, "too_long");
        p.check.sessions?.refs.delete(p.receipt.sessionId);
        if (stall || loss.reason === "conversation_too_long" || p.exposed.aborted || p.resources.plan.work?.unread)
          await p.resources.step("conversation_remove_failed", () => forgetConversation(host, request.fence.runId));
      }
      const earlier =
        owned && p && stall && !stop.aborted && !p.exposed.aborted && !p.resources.plan.work?.unread
          ? await fresh.captureWork(p, stall, stop)
          : undefined;
      // The owner or deadline can still interrupt while the program closes, a tool finishes or work is captured.
      const cancel = stop.reason;
      const shutdown = cancel instanceof CancelledFailure && cancel.message === "WORKER_SHUTDOWN";
      if (stall && stop.aborted && !shutdown) loss = lossOf(interruption(stop), started);
      // Acknowledge shutdown even when the journal must keep the stall that preceded it.
      const stopped = loss.reason === "stopped" || (stall !== undefined && shutdown);
      // The SDK also cancels a late activity whose heartbeat expired. Only an explicit stop is free.
      if (stopped && cancel instanceof CancelledFailure && !shutdown && cancel.message !== "CANCELLED")
        loss = lossOf(new Refusal(cancel.message === "TIMED_OUT" ? "deadline" : "turn_lost"), started);
      // Whatever else went wrong would let the run try again. After a stop, only the journal tells this.
      if (owned && p?.exposed.aborted) loss = lossOf(p.exposed.reason, started);
      if (loss.reason === "host_failure") host.report("host_failure", `The kind of error: ${kindOf(error)}`);
      let recorded = false;
      if (started && p)
        await p.resources.step("journal_write_failed", async () => {
          // A directory sync can fail after the completed record became visible.
          if ((await record.load())?.phase !== "started") return;
          await removeMirrors(root, [record.journalId]);
          await record.write("lost", { loss, ...resumable(p) });
          recorded = true;
        });
      end.resolve();
      const carried = recorded && earlier && loss.reason === earlier.reason && !stop.aborted ? earlier : undefined;
      if (carried) fresh.keep(request.fence.runId, carried);
      // Cleanup already in progress leaves its pending resources for teardown.
      const errors = owned && run.active ? await cleanup(run, run.active.resources) : [];
      if (stopped && p) {
        const cancelled = new CancelledFailure("stopped");
        cancelled.stack = "stopped";
        throw cancelled;
      }
      throw failure("turn_lost", loss, errors);
    } finally {
      // Storage keeps the first count of a turn, so it gets only the whole one.
      usage.publish();
      delete run.executing;
      end.resolve();
      delete run.recorded;
    }
  }
  /** Waits for a place beside the sessions. It holds nothing meanwhile, so no session can wait for it in turn. */
  async function placeToReproduce(signal?: AbortSignal) {
    const until = Date.now() + PLACE_MS;
    // What a failed cleanup left belongs to its own run and doesn't stop the test. A cleanup that still runs does.
    while ([...occupied].filter((run) => !run.pending || run.queued).length >= maxSessions) {
      if (signal?.aborted || Date.now() >= until) return;
      await (options.pause ?? pause)(500);
    }
    if (signal?.aborted) return;
    reproducing = Promise.withResolvers();
    return reproducing;
  }
  const activities = [
    implementActivity("session.reproduce.v1", (request) => {
      const context = asyncLocalStorage.getStore();
      // From the start: it can wait for another reproduction as well as for a place.
      const heartbeat = context && setInterval(() => context.heartbeat(), 5000);
      return reproductions(async () => {
        const { projectId, hostId, itemId, traversalId, resultDigest, repository } = request;
        if (host.projectId !== projectId || host.hostId !== hostId) throw failure("access_denied");
        const unavailable = { resultDigest, outcome: { variant: "refused", reason: "unavailable" } } as const;
        let place: PromiseWithResolvers<void> | undefined;
        try {
          if (!host.reproduction) return unavailable;
          place = await placeToReproduce(context?.cancellationSignal);
          if (!place) return unavailable;
          const file = await host.reproduction.read(resultDigest);
          const test = file && readStageResult(file, resultDigest);
          if (
            test?.kind !== "test" ||
            test.projectId !== projectId ||
            test.itemId !== itemId ||
            test.traversalId !== traversalId
          )
            return { resultDigest, outcome: { variant: "refused", reason: "invalid_test" } } as const;
          const runner = await host.reproduction.open((await host.repository(repository)).path, itemId);
          const bytes = Buffer.from(test.body.source);
          const { kind: variant, ...details } = await runner.red(
            test.sourceRevision,
            { path: test.body.path, bytes, digest: digestBytes(bytes) },
            context?.cancellationSignal,
          );
          const report = { resultDigest, outcome: { variant, ...details } };
          return validateUntrustedReproduction(report) ? report : unavailable;
        } catch {
          return unavailable;
        } finally {
          if (place) reproducing = undefined;
          place?.resolve();
        }
      }).finally(() => clearInterval(heartbeat));
    }),
    implementActivity("session.probe.v1", (request) =>
      checkProgram(async () => {
        const { requestId, projectId, profileId, probeGeneration } = request;
        const check = profiles.get(profileId);
        if (!check?.probe)
          return { requestId, projectId, profileId, probeGeneration, outcome: "inconclusive" } as const;
        return check.probe(request);
      }),
    ),
    implementActivity("session.provision.v1", async (request) => {
      const result = await inRun(request.runId, (run) => provision(run, request));
      // The draining worker cannot hand out a session. Let Temporal retry on the next worker.
      const reason = asyncLocalStorage.getStore()?.cancellationSignal.reason;
      if (reason instanceof CancelledFailure && reason.message === "WORKER_SHUTDOWN") throw reason;
      if (stopping) throw failure("WorkerShutdown");
      return result;
    }),
    implementActivity("session.runTurn.v1", async (request) => {
      const record = journal(root, request);
      const usage = attemptUsage(host, request, record.journalId, send);
      let activitySignal: AbortSignal | undefined;
      let limitMs = TURN_MS;
      let heartbeat: NodeJS.Timeout | undefined;
      try {
        return await inRun(request.fence.runId, (run) => {
          const context = asyncLocalStorage.getStore();
          if (context) {
            context.heartbeat();
            limitMs = context.info.startToCloseTimeoutMs;
            heartbeat = setInterval(() => context.heartbeat(), 5_000);
            activitySignal = AbortSignal.any([
              context.cancellationSignal,
              AbortSignal.timeout(Math.max(1, context.info.startToCloseTimeoutMs - 15000)),
            ]);
          }
          return runTurn(run, request, record, usage, activitySignal, Date.now() + limitMs - SEAL_MS);
        });
      } finally {
        // The journal and cleanup have their own outcome, and teardown can proceed while the send settles.
        await usage.settled(activitySignal).finally(() => clearInterval(heartbeat));
      }
    }),
    // Control can give a turn up while it still ends here. Only its end shows whether another try is allowed.
    implementActivity("session.readJournal.v1", async (request) => {
      const { runId, fence, originalAttemptId } = request;
      const run = runs.get(runId);
      // Only a stop asks under the turn's own attempt. The activity's cancel comes with a heartbeat, so it can be late.
      if (run?.active && fence.attemptId === originalAttemptId && isCurrent(run.active.receipt, fence))
        run.executing?.abort();
      // A broken seal or a different binding won't improve when the host comes back.
      async function read() {
        try {
          return await readJournal(host, request);
        } catch (error) {
          if (
            error instanceof Refusal &&
            ["attempt_superseded", "journal_scope", "journal_invalid", "journal_conflict"].includes(error.message)
          )
            throw failure(error.message);
          return undefined;
        }
      }
      // A sealed journal never changes again, so nobody has to wait until the turn is cleared away.
      async function sealed() {
        const found = await read();
        return found?.variant === "found" && found.phase !== "started" ? found : undefined;
      }
      const running = run?.recorded;
      const found = (await sealed()) ?? (running && (await running.then(sealed)));
      if (found) return found;
      return inRun(runId, async () => {
        const result = await read();
        if (!result) throw failure("journal_unavailable");
        return result;
      });
    }),
    implementActivity("session.teardown.v1", async (request) => {
      const { sessionId, projectId, assignmentId, runId, fence } = request;
      const matches = (p: Prepared) =>
        sessionId === p.receipt.sessionId &&
        projectId === p.receipt.projectId &&
        assignmentId === p.receipt.assignmentId &&
        runId === p.receipt.runId &&
        isCurrent(fence, p.receipt);
      const current = runs.get(runId);
      // While the sandbox is being prepared, nothing is active yet.
      const ending = current && (!current.active || matches(current.active)) ? current : undefined;
      if (ending) ending.teardowns++;
      if (ending?.active) ending.executing?.abort();
      return inRun(runId, async (run) => {
        const { active } = run;
        if (projectId !== host.projectId || fence.runId !== runId) throw failure("invalid_request");
        if (!active) {
          try {
            // A delayed provision must not open this attempt after we have confirmed its absence.
            const path = attemptPath(root, fence);
            if ((await read(path)) === undefined) await replace(path, "closed");
            await finishCleanup(run);
          } catch {
            throw failure("cleanup_failed");
          }
          return { sessionId, disposition: "absent" } as const;
        }
        if (!matches(active)) throw failure("attempt_superseded");
        const errors = await cleanup(run, active.resources);
        if (errors.length) throw failure("cleanup_failed", errors);
        return { sessionId, disposition: "removed" } as const;
      }).finally(() => {
        if (ending) ending.teardowns--;
      });
    }),
    implementActivity("session.workerStatus.v1", async ({ projectId, hostId }) => {
      if (projectId !== host.projectId || hostId !== host.hostId) throw failure("invalid_request");
      const signal = AbortSignal.timeout(10_000);
      const statuses = await Promise.all(
        Object.keys(host.profiles).map(
          (profileId) =>
            profiles.get(profileId)?.status(signal) ??
            ({ variant: "refused", profileId, reason: "program_unavailable" } as const),
        ),
      );
      return { projectId, hostId, profiles: statuses };
    }),
    implementActivity("session.pollQuota.v1", async ({ projectId, provider, providerAccountRef }) => {
      if (
        projectId !== host.projectId ||
        !Object.values(host.profiles).some(
          (p) => p.provider === provider && p.providerAccountRef === providerAccountRef,
        )
      )
        throw failure("access_denied");
      // Profiles can share a login. Use the first available profile.
      const signal = AbortSignal.timeout(10_000);
      for (const check of profiles.values()) {
        if (check.provider !== provider || check.providerAccountRef !== providerAccountRef || !check.runtime.pollQuota)
          continue;
        if ((await check.status(signal)).variant !== "ready") continue;
        const reading = await check.runtime.pollQuota(providerAccountRef).catch(() => null);
        if (
          validateQuotaObservation(reading) &&
          reading.provider === provider &&
          reading.providerAccountRef === providerAccountRef
        )
          return reading;
        break;
      }
      return { provider, providerAccountRef, observedAt: new Date().toISOString(), variant: "unavailable" };
    }),
  ] as const;
  const epoch = randomUUID();
  const files = agentFiles(root);
  async function observeAgents(report: (line: string) => void, signal: AbortSignal) {
    const observedAt = Date.now();
    const inContainer = ({ active, pending }: Run) => {
      const plan = (active?.resources ?? pending)?.plan;
      return !!plan && !plan.machine;
    };
    // Work on this computer needs no Docker, so ask it only when a run uses it.
    const found =
      host.machine && ![...runs.values()].some(inContainer)
        ? undefined
        : await host.containers.listManaged({ projectId: host.projectId, kind: "sandbox" });
    if (found && !found.ok) throw new Error("Sandbox inventory unavailable");
    const containers = (found?.value.containers ?? []).flatMap(({ id, labels, kind, projectId }) => {
      const runId = labels["factory.run_id"];
      const assignmentId = labels["factory.assignment_id"];
      return kind === "sandbox" && projectId === host.projectId && runId && assignmentId
        ? [{ id, runId, assignmentId } satisfies HostContainer]
        : [];
    });
    const agents = [...runs].flatMap(([runId, run]): HostAgent[] => {
      const resource = run.active?.resources ?? run.pending;
      if (!resource) return [];
      const { containerId } = resource;
      const program = resource.program?.();
      return [
        {
          runId,
          assignmentId: resource.plan.receipt.assignmentId,
          generation: resource.plan.receipt.generation,
          working: !!run.active && !!run.executing,
          ...(!resource.plan.machine && containerId !== undefined && { containerId }),
          ...(program && { process: program }),
        },
      ];
    });
    await files.inventory.write({ epoch, observedAt, agents, containers });
    const orders = await files.orders.read();
    if (orders?.epoch !== epoch || Date.now() - orders.observedAt > 35_000) return;
    for (const action of orders.corrections) {
      if (signal.aborted) return;
      try {
        if (action.kind === "remove") {
          const { id, runId, assignmentId } = action.container;
          if (reproducing || runs.has(runId) || !containers.some((box) => box.id === id)) continue;
          await inRun(runId, async (run) => {
            if (run.active || run.pending || reproducing) return;
            const scope = { kind: "sandbox", projectId: host.projectId, runId, assignmentId } as const;
            const removed = await host.containers.remove(id, scope, { force: true });
            if (removed.ok) report(`Ticket assignment ${assignmentId} had an orphan container ${id}. Removed it.`);
          });
        } else if (action.kind !== "release") {
          const { agent } = action;
          const { runId } = agent;
          const run = runs.get(runId);
          const resource = run?.active?.resources ?? run?.pending;
          if (!run || resource?.plan.receipt.generation !== agent.generation) continue;
          if (action.kind === "cleanup") {
            run.executing?.abort(new Refusal("turn_lost"));
            await inRun(runId, async (current) => {
              if (current.active?.resources === resource) {
                if ((await cleanup(current, resource)).length) return;
              } else if (current.pending === resource) await finishCleanup(current);
              else return;
              report(
                `Ticket ${action.itemId ?? `assignment ${agent.assignmentId}`} had an unneeded session ${runId}. Cleaned it up.`,
              );
            });
          } else if (run.active?.resources === resource && run.executing && !run.executing.signal.aborted) {
            const program = resource.program?.();
            const { reason } = action;
            const gone =
              reason === "container gone"
                ? !resource.plan.machine &&
                  resource.containerId === agent.containerId &&
                  !containers.some((box) => box.id === agent.containerId)
                : program?.alive === false &&
                  program.pid === agent.process?.pid &&
                  program.startedAt === agent.process?.startedAt;
            if (!gone) continue;
            run.executing.abort(new Refusal("turn_lost"));
            report(`Ticket ${action.run.itemId} run ${runId} lost its ${reason.split(" ")[0]}. Started turn recovery.`);
          }
        }
      } catch {
        // The next inventory can confirm this order again.
      }
    }
  }

  return {
    activities,
    async stopping() {
      stopping = true;
      // Recovery can find this even if the turn never starts or the runner dies before its final write.
      await Promise.all(
        Array.from(runs.values(), async ({ active }) => {
          if (active) await replace(attemptPath(root, active.receipt), "stopped");
        }),
      );
    },
    observeAgents,
    retryUsage,
    needsProbe: (profileId: string) => !!profiles.get(profileId)?.probe,
    pins: async (profileId: string) => {
      const check = profiles.get(profileId);
      if (!check) throw failure("runtime_configuration_invalid");
      try {
        return await check.pins();
      } catch (error) {
        reportCause(host.report, check.provider, "check_failed", error);
        throw failure("program_unavailable");
      }
    },
  };
}
