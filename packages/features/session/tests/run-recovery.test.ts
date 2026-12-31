import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import type { JournalRequest } from "@acharapakha/factory-contracts";
import { Context } from "@temporalio/activity";
import { ApplicationFailure, CancelledFailure } from "@temporalio/workflow";
import {
  askFirst,
  assertNoSummary,
  at,
  closeOwnLabs,
  command,
  completion,
  cutOff,
  denyFirst,
  endedWith,
  endTurnByStop,
  fencesOf,
  fixture,
  giveUp,
  keepWorking,
  lab,
  limitTurn,
  loseTurn,
  nonNative,
  ownLab,
  pollable,
  projectId,
  refuseHost,
  selected,
  states,
  summarySchedules,
  unproven,
  winner,
} from "./harness.ts";

// Why: while the item stays in its stage nobody else may free the slot, so its next run would wait for it for ever.
/** Control does not take the slot of an ended run back for `ms`. */
function holdSlot(f: ReturnType<typeof fixture>, ms: number, then?: () => Promise<unknown>) {
  const release = f.fakes["scheduling.release.v1"];
  if (!release) expect.unreachable();
  let since: number | undefined;
  f.fakes["scheduling.release.v1"] = async (input) => {
    if (input.reason === "ended") {
      const now = await lab.env.currentTimeMs();
      if (since === undefined) await then?.();
      since ??= now;
      if (now - since < ms) throw new Error("no connection");
    }
    return release(input);
  };
}

function downtime() {
  const stopped = Promise.withResolvers<void>();
  return {
    stop() {
      lab.stopHost();
      stopped.resolve();
    },
    async restart() {
      await lab.env.skipUntil(stopped.promise);
      await lab.env.sleep("65s");
      lab.startHost();
    },
  };
}

describe("run recovery", () => {
  afterEach(closeOwnLabs);
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  it("replays an open history that already charged a shutdown against the limit", async () => {
    const old = await ownLab(true);
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 0;
    endTurnByStop(f, async () => {});
    f.fakes["session.runTurn.v1"] = async (i) => {
      f.executions.push(i);
      throw ApplicationFailure.nonRetryable("shutdown", "WorkerShutdown");
    };
    let replayed = false;
    f.hooks.transition = async ({ toState }) => {
      if (toState !== "failed") return;
      const execution = Context.current().info.workflowExecution;
      if (!execution) expect.unreachable();
      await old.replayWithCurrent(execution.workflowId, execution.runId);
      replayed = true;
    };
    expect((await old.run(f)).result).toMatchObject({ cause: "recovery_exhausted" });
    expect(replayed).toBe(true);
  });

  it("replays an open run across worker stops without spending a recovery", async () => {
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 0;
    f.fakes["session.runTurn.v1"] = async (i) => {
      if (f.executions.push(i) === 1) throw ApplicationFailure.nonRetryable("shutdown", "WorkerShutdown");
      await lab.env.replay(lab.handle(f).workflowId);
      if (f.executions.length === 2) await lab.env.sleep("31s");
      return completion(i);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, originalGeneration }) => {
      // The first loss is already in history, but the recovery decision is still ahead.
      await lab.env.replay(lab.handle(f).workflowId);
      const killed = f.executions[1];
      if (!killed || originalGeneration !== 2) return { variant: "missing", projectId, runId, logicalTurn };
      const { journalRef: journalId, journalDigest: digest } = completion(killed);
      return {
        variant: "found",
        projectId,
        runId,
        logicalTurn,
        journalId,
        digest,
        fence: killed.fence,
        batchId: killed.batchId,
        phase: "started",
        stoppedByFactory: true,
      };
    };
    expect((await lab.run(f)).result.variant).toBe("completed");
    expect(f.executions.map((i) => i.fence.generation)).toEqual([1, 2, 3]);
  });

  it("a queued turn that times out during shutdown costs no recovery", async () => {
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 0;
    const host = downtime();
    const present = f.fakes["messaging.present.v1"];
    if (!present) expect.unreachable();
    f.fakes["messaging.present.v1"] = async (input) => {
      if (input.fence.generation === 1) host.stop();
      return present(input);
    };
    f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, originalGeneration }) => ({
      variant: "missing",
      projectId,
      runId,
      logicalTurn,
      ...(originalGeneration === 1 && { stoppedByFactory: true }),
    });
    expect((await lab.run(f, host.restart)).result.variant).toBe("completed");
    expect(f.executions.map((i) => i.fence.generation)).toEqual([2]);
  });

  it("a stop marker on a started journal still charges a loss reported by the runner", async () => {
    const f = fixture();
    f.snapshot.values["run.max_recoveries"] = 0;
    loseTurn(f, false);
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    f.fakes["session.readJournal.v1"] = async (input) => ({ ...(await read(input)), stoppedByFactory: true });
    expect(await unproven(f)).toMatchObject({ cause: "recovery_exhausted" });
  });

  for (const reason of ["stopped", "host_failure"]) {
    it(`a heartbeat timeout respects the journal loss ${reason}`, async () => {
      const f = fixture();
      f.snapshot.values["run.max_recoveries"] = 0;
      endTurnByStop(f, async () => {}, reason);
      f.fakes["session.runTurn.v1"] = async (i) => {
        if (f.executions.push(i) === 1) await lab.env.sleep("31s");
        return completion(i);
      };
      const { result } = await lab.run(f);
      expect(result.variant).toBe(reason === "stopped" ? "completed" : "failed");
    });
  }

  for (const recovering of [false, true])
    it(`retries preparation after shutdown outlasts the queue timeout (recovering: ${recovering})`, async () => {
      const f = fixture();
      if (recovering) loseTurn(f, false);
      const provision = f.fakes["session.provision.v1"];
      if (!provision) expect.unreachable();
      const host = downtime();
      const generations: number[] = [];
      f.fakes["session.provision.v1"] = async (i) => {
        if (generations.push(i.generation) === (recovering ? 2 : 1)) {
          host.stop();
          throw ApplicationFailure.retryable("shutdown", "WorkerShutdown");
        }
        return provision(i);
      };
      const { result } = await lab.run(f, host.restart);
      expect(result.variant).toBe("completed");
      expect(generations).toEqual(recovering ? [1, 2, 2] : [1, 1]);
    });

  for (const repeated of [false, true])
    it(`replaces an interrupted preparation under a new fence (repeated refusal: ${repeated})`, async () => {
      const f = fixture();
      loseTurn(f, false);
      const provision = f.fakes["session.provision.v1"];
      if (!provision) expect.unreachable();
      const generations: number[] = [];
      f.fakes["session.provision.v1"] = async (i) => {
        generations.push(i.generation);
        if (generations.length === 2) throw ApplicationFailure.nonRetryable("shutdown", "WorkerShutdown");
        if (generations.length === 3 || (repeated && generations.length === 4))
          return {
            variant: "provision_failed",
            failingCheck: "turn_lost",
            problem: {
              type: "urn:factory:problem:invalid_request",
              title: "Refused",
              status: 400,
              code: "invalid_request",
              retryable: false,
              correlationId: "refused",
            },
          };
        return provision(i);
      };
      if (repeated) expect(await unproven(f)).toMatchObject({ cause: "recovery_exhausted" });
      else expect((await lab.run(f)).result.variant).toBe("completed");
      expect(generations).toEqual([1, 2, 2, 3]);
    });

  // Why: a checkpoint won by another writer carries the next objective even after empty disclosure or loss.
  for (const lost of [true, false])
    it(`continues a stored checkpoint after ${lost ? "loss" : "empty disclosure"}`, async () => {
      const f = fixture();
      if (lost) {
        loseTurn(f);
        nonNative(f);
      } else denyFirst(f);
      winner(f);
      if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
      expect<unknown>(f.reports.map((r) => [r.outcome, r.logicalTurn.logicalTurnSeq])).toStrictEqual([
        ["success", 1],
        ["success", 2],
      ]);
      if (f.commits[0]?.logicalTurn.logicalTurnSeq !== 2) expect.unreachable();
      if (lost) if (f.commits[0]?.fence.generation !== 2) expect.unreachable();
    });

  // Why: a sealed result is independent of native resume and future host availability.
  it("commits sealed work before attempting another assembly", async () => {
    const f = fixture();
    loseTurn(f, true);
    nonNative(f);
    const { histories } = await lab.run(f);
    const calls =
      histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes?.activityType?.name ?? []) ?? [];
    if (calls.filter((n) => n === "session.recordAssembly.v1").length !== 1) expect.unreachable();
    if (f.commits.length !== 1) expect.unreachable();
    if (!(calls.indexOf("session.commitTurn.v1") < calls.indexOf("session.teardown.v1"))) expect.unreachable();
  });

  // The grant survives recovery. Only the attempt that took it over can give it back.
  it("a recovered turn releases its original grant under the new fence", async () => {
    const f = fixture();
    loseTurn(f, true);
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    const release = f.releases.find((r) => r.reason === "ended");
    if (!release?.reservationIds) expect.unreachable();
    if (release.generation !== 1) expect.unreachable();
    if (release.fence.generation !== 2) expect.unreachable();
    expect<unknown>(release.fence).toStrictEqual(f.commits[0]?.fence);
  });

  // Why: control can store the new attempt although its answer is lost. A slot that nobody gives back stays taken for good.
  it("a run gives its slot back as the stored attempt whose answer it never got", async () => {
    const f = fixture();
    loseTurn(f);
    const fence = f.fakes["session.fenceAttempt.v1"];
    if (!fence) expect.unreachable();
    let stored: Awaited<ReturnType<typeof fence>> | undefined;
    f.fakes["session.fenceAttempt.v1"] = async (i) => {
      const next = await fence(i);
      if (i.variant !== "new_attempt") return next;
      const lost = stored !== undefined;
      stored = next;
      if (lost) throw ApplicationFailure.nonRetryable("the answer was lost");
      return next;
    };
    let released: number | undefined;
    f.fakes["scheduling.release.v1"] = async (i) => {
      if (!stored) expect.unreachable();
      if (i.fence.generation < stored.generation)
        return { variant: "stale_generation", currentGeneration: stored.generation };
      expect(i.fence).toStrictEqual(stored);
      released = i.fence.generation;
      return { variant: "released" };
    };
    await expect(lab.run(f)).rejects.toThrow();
    if (stored?.generation !== 2) expect.unreachable();
    if (released !== 2) expect.unreachable();
  });

  // Why: a stop puts the quota write off until the attempt is fenced. The next reader would take the account for unused.
  it("a finished turn is counted although a stop comes and the answer about the next attempt is lost", async () => {
    const f = fixture();
    const fence = f.fakes["session.fenceAttempt.v1"];
    const commit = f.fakes["session.commitTurn.v1"];
    if (!(fence && commit)) expect.unreachable();
    let attempts = 0;
    f.fakes["session.fenceAttempt.v1"] = async (i) => {
      const next = await fence(i);
      if (i.variant === "new_attempt" && ++attempts === 2) throw ApplicationFailure.nonRetryable("the answer was lost");
      return next;
    };
    f.fakes["session.commitTurn.v1"] = async (i) => {
      await command(f, "stop");
      return commit(i);
    };
    f.fakes["session.readTurn.v1"] = async (i) => ({
      ...i,
      askIds: [],
      checkIns: [],
      failureObservations: [],
      turnOutcome: "continue",
      restart: true,
    });
    await expect(lab.run(f)).rejects.toThrow();
    if (attempts !== 2) expect.unreachable();
    expect(f.reports.map((r) => r.outcome)).toStrictEqual(["success"]);
  });

  // Why: the quota reader has no authority to host the run.
  it("returns to the granted host after polling another host", async () => {
    const f = fixture();
    pollable(f);
    limitTurn(f);
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
    let n = 0;
    f.fakes["scheduling.admit.v1"] = async (i) =>
      ++n === 1 ? { variant: "binding_exhausted", hostId: "poll", providerAccountRef: "account" } : grant(i);
    const { histories } = await lab.run(f, undefined, "poll");
    const calls = histories[0]?.events?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? []) ?? [];
    expect(
      calls.filter((a) => a.activityType?.name === "session.pollQuota.v1").map((a) => a.taskQueue?.name),
    ).toStrictEqual(["run.poll", "run.host"]);
    expect(
      calls.filter((a) => a.activityType?.name === "session.provision.v1").map((a) => a.taskQueue?.name),
    ).toStrictEqual(["run.host", "run.host"]);
  });

  // Why: an elapsed reset is a single hint, not a permanent replacement for backoff.
  it("backs off after polling a stale reset", async () => {
    const f = fixture();
    pollable(f);
    limitTurn(f);
    const quota = f.fakes["usage.quotaState.v1"];
    if (!quota) expect.unreachable();
    let polls = 0;
    const poll = f.fakes["session.pollQuota.v1"];
    if (!poll) expect.unreachable();
    f.fakes["session.pollQuota.v1"] = async (input) => {
      polls++;
      return poll(input);
    };
    const grant = f.fakes["scheduling.admit.v1"];
    if (!grant) expect.unreachable();
    f.fakes["scheduling.admit.v1"] = async (i) =>
      polls > 1
        ? grant(i)
        : { variant: "binding_exhausted", providerAccountRef: "account", hostId: "host", resetsAt: at };
    f.fakes["usage.quotaState.v1"] = async (i) => ({ ...(await quota(i)), freshness: polls === 1 ? "stale" : "fresh" });
    const { histories } = await lab.run(f);
    // Recording the suspension takes part of the wait. Measure from the refusal to the next poll.
    const times = histories[0]?.events?.flatMap((e) =>
      ["scheduling.admit.v1", "session.pollQuota.v1"].includes(
        e.activityTaskScheduledEventAttributes?.activityType?.name ?? "",
      )
        ? [Number(e.eventTime?.seconds) * 1000 + Number(e.eventTime?.nanos ?? 0) / 1e6]
        : [],
    );
    if (!(times && Number(times[1]) - Number(times[0]) >= 1000)) expect.unreachable();
    if (!(Number(times[3]) - Number(times[2]) >= 60_000)) expect.unreachable();
  });

  // Why: settings activations do not represent unsuccessful quota polls.
  it("keeps the original poll deadline through activation", async () => {
    const f = fixture();
    limitTurn(f);
    const waiting = Promise.withResolvers<void>();
    f.hooks.transition = async (i) => {
      if (i.toState === "suspended") waiting.resolve();
    };
    const { histories } = await lab.run(f, async () => {
      await waiting.promise;
      await lab.env.sleep("5s");
      await lab.handle(f).signal("session.snapshotActivated.v1", { projectId, eventId: "new" });
    });
    const events = histories[0]?.events ?? [];
    const closed = events.findLastIndex(
      (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.recordTransition.v1",
    );
    const waits = events
      .slice(0, closed)
      .flatMap((e) =>
        e.timerStartedEventAttributes ? [Number(e.timerStartedEventAttributes.startToFireTimeout?.seconds)] : [],
      );
    expect(waits.filter((n) => n <= 60)).toStrictEqual([30]);
  });

  // Why: every path that prepares a replacement assembly must refresh a stale selector.
  for (const quota of [false, true])
    it(`reselects after stale revision during ${quota ? "quota reset" : "native recovery"}`, async () => {
      const f = fixture();
      if (quota) limitTurn(f);
      else loseTurn(f, false);
      const assembly = f.fakes["session.recordAssembly.v1"];
      if (!assembly) expect.unreachable();
      const attempts: string[] = [];
      // The slot released by a stale assembly need not be available immediately.
      const grant = f.fakes["scheduling.admit.v1"];
      if (!grant) expect.unreachable();
      let withheld = false;
      f.fakes["scheduling.admit.v1"] = async (i) => {
        if (quota && !withheld && attempts.length === 2) {
          withheld = true;
          return { variant: "unavailable", reason: "no_slot" };
        }
        return grant(i);
      };
      f.fakes["session.recordAssembly.v1"] = async (i) => {
        attempts.push(i.fence.attemptId);
        if (attempts.length === 2) throw ApplicationFailure.nonRetryable("stale", "stale_revision");
        return assembly(i);
      };
      const { histories } = await lab.run(f);
      if (new Set(attempts).size !== 3) expect.unreachable();
      if (
        histories[0]?.events?.filter(
          (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "releases.resolveRuntime.v1",
        ).length !== 3
      )
        expect.unreachable();
      if (quota) if (f.releases.filter((r) => r.reason === "interrupted").length !== 1) expect.unreachable();
    });

  // Why: nothing promises that a journal gets complete, and the wait holds the slot and every command.
  for (const end of ["limit", "stop", "cancel"] as const)
    it(`the wait for a journal that stays incomplete ends by ${end}`, async () => {
      const f = fixture();
      loseTurn(f, true);
      let reads = 0;
      f.fakes["recovery.ingestJournal.v1"] = async (i) => {
        if (++reads === 2 && end !== "limit") await command(f, end);
        return { ...i, status: "incomplete", entries: [] };
      };
      f.hooks.transition = async (i) => {
        if (i.toState === "stopped") await command(f, "cancel");
      };
      const { result } = await lab.run(f);
      const { runId } = f.start;
      if (end === "limit") {
        expect(result).toStrictEqual({ variant: "failed", runId, cause: "recovery_exhausted" });
        if (!(reads > 30 && reads < 70)) expect.unreachable();
      } else {
        if (result.variant !== "cancelled") expect.unreachable();
        expect(states(f).includes("stopped")).toBe(end === "stop");
        if (!(reads <= 3)) expect.unreachable();
        if (f.abandonments[0]?.event !== "stop_or_cancel") expect.unreachable();
      }
      if (!f.releases.length) expect.unreachable();
      if (f.commits.length !== 0) expect.unreachable();
    });

  // Why: the owner needs the error that ended the run, not one from its clean-up.
  for (const broken of [false, true])
    it(`a run that ends by an error ends its fence${broken ? ", and a refusal there hides nothing" : ""}`, async () => {
      const f = fixture();
      const fence = f.fakes["session.fenceAttempt.v1"];
      if (!fence) expect.unreachable();
      const fenced: string[] = [];
      f.fakes["session.fenceAttempt.v1"] = async (i) => {
        fenced.push(i.variant);
        if (broken && i.variant === "stop") throw ApplicationFailure.nonRetryable("superseded", "attempt_superseded");
        return fence(i);
      };
      f.fakes["session.prepareCommit.v1"] = async () => {
        throw ApplicationFailure.nonRetryable("no file", "journal_not_found");
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("journal_not_found", /no file/));
      expect(fenced).toStrictEqual(["new_attempt", "stop"]);
      if (!f.releases.length) expect.unreachable();
    });

  // Why: an incomplete ingestion delays the checkpoint, while foreign evidence is invalid.
  for (const foreign of [false, true])
    it(foreign ? "rejects ingestion from another run" : "waits for complete ingestion", async () => {
      const f = fixture();
      loseTurn(f, true);
      let n = 0;
      f.fakes["recovery.ingestJournal.v1"] = async (i) => ({
        ...i,
        ...(foreign ? { runId: fixture().start.runId } : {}),
        status: ++n === 1 ? "incomplete" : "complete",
        entries: [],
      });
      if (foreign) await expect(lab.run(f)).rejects.toMatchObject({ name: "WorkflowFailedError" });
      else {
        if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
        if (n !== 2) expect.unreachable();
      }
    });

  // Why: a rejected successor cannot become the reason for an unrelated failover.
  it("ignores an early successor before provider failover", async () => {
    const f = fixture();
    f.hooks.transition = async (i) => {
      if (i.fromState === "admitting")
        await lab.handle(f).signal("session.successorStarted.v1", {
          projectId,
          assignmentId: f.start.assignmentId,
          runId: f.start.runId,
          successorRunId: "early",
        });
    };
    loseTurn(f);
    nonNative(f);
    winner(f);
    f.fakes["scheduling.chooseProfile.v1"] = async ({ fence }) =>
      fence.generation === 1 ? { ...selected, skipped: [] } : { variant: "no_eligible_profile", skipped: [] };
    expect(await unproven(f)).toStrictEqual({ variant: "superseded", cause: "failover_decided", runId: f.start.runId });
  });

  // Why: retrying withheld output would repeat the risk and hide the reason from the owner.
  for (const [reason, message, told] of [
    ["protected_value_shown", /protected value/, "by the turn"],
    ["protected_value_shown", /protected value/, "by its journal only"],
    ["brief_withheld", /research brief/, "by the turn"],
    ["brief_withheld", /research brief/, "by its journal only"],
  ] as const)
    it(`${reason} ends the run at once, told ${told}`, async () => {
      const f = fixture();
      const loss = {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason,
      } as const;
      f.fakes["session.runTurn.v1"] = async (i) => {
        f.executions.push(i);
        const reported = told === "by the turn" ? loss : { ...loss, errorClass: "transient", reason: "lost" };
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", reported);
      };
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
        const [lost] = f.executions;
        if (!(lost && told === "by its journal only")) expect.unreachable();
        const { journalRef: journalId, journalDigest: digest } = completion(lost);
        const { fence, batchId } = lost;
        return {
          ...{ variant: "found", projectId, runId, logicalTurn, fence, batchId, journalId, digest },
          ...{ phase: "lost", loss },
        } as const;
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith(reason, message));
      await assertNoSummary(f);
      if (f.executions.length !== 1) expect.unreachable();
      expect(states(f).at(-1)).toBe("failed");
      if (f.abandonments.length !== 1) expect.unreachable();
      if (!f.releases.length) expect.unreachable();
    });

  // Why: the final fence rechecks an unread stopped turn, even after a later turn has produced a result.
  it("a protected value first found during close leaves no summary", async () => {
    const f = fixture();
    const asked = cutOff(f, "shown", () => command(f, "stop"));
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    f.fakes["session.readJournal.v1"] = async (input) => {
      const [cut] = f.executions;
      if (!cut) expect.unreachable();
      const journal = await read({ ...input, fence: cut.fence });
      return states(f).at(-1) === "completed"
        ? journal
        : { variant: "missing", projectId: input.projectId, runId: input.runId, logicalTurn: input.logicalTurn };
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "resume");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("protected_value_shown", /protected value/));
    if (asked.length !== 2) expect.unreachable();
    expect(states(f).at(-1)).toBe("completed");
    await assertNoSummary(f);
  });

  // A stop can arrive after the write was sent. Let it fence while the same activity is still retrying.
  it("a stop overtakes a live quota write without losing its retry", async () => {
    const f = fixture();
    const fences = fencesOf(f);
    const seen: string[][] = [];
    f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
      seen.push([...fences]);
      if (f.reports.push(turn) === 1) {
        await command(f, "stop");
        throw ApplicationFailure.create({ message: "no answer", nextRetryDelay: "30s" });
      }
      return { variant: "duplicate", currentRevision: 1 };
    };
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await giveUp(f);
    };
    if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
    expect(seen).toStrictEqual([["new_attempt"], ["new_attempt", "stop"]]);
    expect(f.reports[0]).toStrictEqual(f.reports[1]);
  });

  // The last read needs the live attempt. Its quota writes can take longer than the time left for the fence.
  it("a slow quota write for an unread stopped turn cannot exhaust the closing fence", async () => {
    const f = fixture();
    pollable(f);
    const fences = fencesOf(f);
    endTurnByStop(f, () => command(f, "stop"), "provider_unavailable");
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await command(f, "resume");
    };
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    let reads = 0;
    f.fakes["session.readJournal.v1"] = async (input) => {
      const journal = await read(input);
      if (++reads === 1) {
        const { projectId, runId, logicalTurn } = input;
        return { variant: "missing", projectId, runId, logicalTurn };
      }
      if (reads === 2) {
        // A cancellation before teardown means that even a completed run must prove its fence.
        await giveUp(f);
        throw ApplicationFailure.create({ message: "slow journal", nextRetryDelay: "105s" });
      }
      return journal;
    };
    const delayed = () => ApplicationFailure.create({ message: "answer lost", nextRetryDelay: "45s" });
    const attempts: string[][] = [];
    f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
      if (turn.outcome === "outage") {
        attempts.push([...fences]);
        if (f.reports.push(turn) === 1) {
          // Rebuild the closed fence while the first write still has no reply.
          await lab.env.replay(lab.handle(f).workflowId);
          throw delayed();
        }
      }
      return { variant: "accepted", revision: 1 };
    };
    let observations = 0;
    f.fakes["usage.observe.v1"] = async () => {
      if (++observations === 1) throw delayed();
      return { variant: "accepted", revision: 2 };
    };
    const { result, histories } = await lab.run(f);
    if (result.variant !== "completed") expect.unreachable();
    const closed = ["new_attempt", "stop", "new_attempt", "stop"];
    expect(attempts).toStrictEqual([closed, closed]);
    if (observations !== 2) expect.unreachable();
    expect(f.reports[0]?.fence).toStrictEqual(f.executions[0]?.fence);
    expect(f.reports[0]).toStrictEqual(f.reports[1]);
    if (
      histories[0]?.events?.filter(
        (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "usage.recordQuotaTurn.v1",
      ).length !== 2
    )
      expect.unreachable();
  });

  for (const [kind, write] of [
    ["stop", "usage.recordQuotaTurn.v1"],
    ["cancel", "usage.observe.v1"],
  ] as const)
    it(`a ${kind} fences before a permanent quota refusal from ${write}`, async () => {
      const f = fixture();
      pollable(f);
      const fences = fencesOf(f);
      endTurnByStop(f, () => command(f, kind), "provider_unavailable");
      f.hooks.transition = async ({ toState }) => {
        if (toState === "stopped") await giveUp(f);
      };
      const seen: string[][] = [];
      f.fakes[write] = async () => {
        seen.push([...fences]);
        throw ApplicationFailure.nonRetryable("refused", "invalid_request");
      };
      if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
      expect(seen).toStrictEqual([["new_attempt", "stop"]]);
      if (f.abandonments[0]?.event !== "stop_or_cancel") expect.unreachable();
      expect(states(f).includes("stopped")).toBe(kind === "stop");
    });

  for (const outcome of ["limit", "success"] as const)
    it(`a terminal abandonment records ${outcome} after the closing fence`, async () => {
      const f = fixture();
      if (outcome === "success") winner(f);
      const fences = fencesOf(f);
      f.fakes["session.runTurn.v1"] = async () => {
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
          kind: "protocol_mismatch",
          errorClass: "adapter_incompatible",
          submissionPhase: "unknown",
          reason: "unknown_frame",
        });
      };
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn, fence }) => {
        const { journalRef: journalId, journalDigest: digest } = completion({ logicalTurn, fence });
        const quotaObservation = {
          variant: "unavailable",
          provider: selected.provider,
          providerAccountRef: "account",
          observedAt: at,
        } as const;
        const turn = { projectId, runId, logicalTurn, fence, batchId: "batch", journalId, digest };
        if (outcome === "success")
          return { variant: "found", ...turn, phase: "completed", result: completion(turn, "continue") };
        const result = { variant: "limit_hit", kind: "quota", logicalTurn, fence, quotaObservation } as const;
        return { variant: "found", ...turn, phase: "limit_hit", result };
      };
      let readings = 0;
      f.fakes["usage.observe.v1"] = async () => {
        if (++readings === 1) throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "1 hour" });
        return { variant: "accepted", revision: 1 };
      };
      const seen: string[][] = [];
      f.fakes["usage.recordQuotaTurn.v1"] = async (turn) => {
        seen.push([...fences]);
        return { variant: "accepted", revision: f.reports.push(turn) };
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("unknown_frame", /not known/));
      expect(seen).toStrictEqual([["new_attempt", "stop"]]);
      if (f.reports[0]?.outcome !== outcome) expect.unreachable();
      expect(readings).toBe(outcome === "limit" ? 1 : 0);
      const { startTime, closeTime } = await lab.handle(f).describe();
      if (!(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000)) expect.unreachable();
    });

  // Why: work may go on without a cancelled run. A value that its agent met would then be passed over in silence, so the
  // run returns its outcome only after it read a journal that names none, and stored its fence.
  for (const [journal, safe] of [
    ["lost", true],
    ["unreadable", false],
    ["started", false],
    ["missing", false],
  ] as const)
    for (const paused of [false, true])
      it(`a run cancelled ${paused ? "after a pause " : ""}in a turn whose journal is "${journal}" ${safe ? "returns its outcome" : "fails, because it can't show that it is safe"}`, async () => {
        const f = fixture();
        const fences = fencesOf(f);
        const asked = cutOff(f, journal, () => (paused ? command(f, "stop") : giveUp(f)));
        if (paused)
          f.hooks.transition = async (i) => {
            if (i.toState === "stopped") await giveUp(f);
          };
        if (safe) {
          if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
        } else await expect(lab.run(f)).rejects.toSatisfy(endedWith("run_end_unproven", /isn't shown/));
        expect(asked).toStrictEqual(["while control answers for it"]);
        expect(fences.at(-1)).toBe("stop");
        if (f.executions.length !== 1) expect.unreachable();
      });

  for (const kind of ["stop", "cancel"] as const)
    it(`a ${kind} in a turn that showed a protected value ends the run with that reason`, async () => {
      const f = fixture();
      const asked = cutOff(f, "shown", () => command(f, kind));
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("protected_value_shown", /protected value/));
      if (asked.length !== 1) expect.unreachable();
      if (f.executions.length !== 1) expect.unreachable();
    });

  // Why: the item waits for this end. A call that is tried again for ever would hold it for ever, and a run that is
  // merely left alone could still write, so it is fenced first.
  for (const [name, handed] of [
    ["messaging.bindBatch.v1", false],
    ["session.abandonTurn.v1", true],
  ] as const)
    it(`a run cancelled while ${name} never succeeds is fenced and ends within minutes`, async () => {
      const f = fixture();
      const fences = fencesOf(f);
      if (handed) cutOff(f, "lost", () => giveUp(f));
      let calls = 0;
      f.fakes[name] = async () => {
        if (++calls === 1 && !handed) await giveUp(f);
        throw new Error("no connection");
      };
      await expect(lab.run(f)).rejects.toSatisfy(endedWith("end_overdue", /didn't in time/));
      const { startTime, closeTime } = await lab.handle(f).describe();
      if (!closeTime) expect.unreachable();
      const minutes = (closeTime.getTime() - startTime.getTime()) / 60_000;
      if (!(minutes >= 5 && minutes < 13)) expect.unreachable(`${minutes} minutes`);
      if (!(calls > 1)) expect.unreachable();
      expect(fences.at(-1)).toBe("stop");
      if (!f.releases.length) expect.unreachable();
    });

  // Why: nobody cancelled these runs, so without a limit of their own they would hold the item and its slot for ever.
  it("a run whose lost turn can never be given up ends within minutes", async () => {
    const f = fixture();
    const fences = fencesOf(f);
    f.snapshot.values["run.max_recoveries"] = 0;
    loseTurn(f);
    f.fakes["session.abandonTurn.v1"] = async () => {
      throw new Error("no connection");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("end_overdue", /didn't in time/));
    const { startTime, closeTime } = await lab.handle(f).describe();
    if (!(closeTime && closeTime.getTime() - startTime.getTime() < 13 * 60_000)) expect.unreachable();
    expect(fences.at(-1)).toBe("stop");
  });

  // Why: a later run of the same item would wait for the slot for up to eight days, and an outage must not cost a ticket.
  for (const variant of ["completed", "failed"] as const) {
    it(`a ${variant} run gives its slot back however long the outage takes`, async () => {
      const f = fixture();
      if (variant === "failed") refuseHost(f);
      holdSlot(f, 60 * 60_000);
      if ((await lab.run(f)).result.variant !== variant) expect.unreachable();
      if (f.releases.at(-1)?.reason !== "ended") expect.unreachable();
    });
    // Why: after a cancel of this run alone, the item could start another run in the same stage, so it must not pass as
    // safe. The factory cancels when the stage or the item ends, and either frees the slot.
    for (const by of ["owner", "factory"] as const)
      it(`a cancel by the ${by} ends the wait of a ${variant} run for its slot`, async () => {
        const f = fixture();
        if (variant === "failed") refuseHost(f);
        let asked = 0;
        holdSlot(f, Number.POSITIVE_INFINITY, () => {
          asked++;
          if (by === "owner") return command(f, "cancel");
          return lab
            .handle(f)
            .signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });
        });
        const outcome = by === "owner" ? await unproven(f) : (await lab.run(f)).result;
        expect(outcome).toMatchObject({ variant, runId: f.start.runId });
        if (asked !== 1) expect.unreachable();
        const { startTime, closeTime } = await lab.handle(f).describe();
        if (!(closeTime && closeTime.getTime() - startTime.getTime() < 2 * 60_000)) expect.unreachable();
      });
  }

  it("a stopped run whose slot can never be given back still answers the owner", async () => {
    const f = fixture();
    cutOff(f, "lost", () => command(f, "stop"));
    const release = f.fakes["scheduling.release.v1"];
    if (!release) expect.unreachable();
    let refused = 0;
    f.fakes["scheduling.release.v1"] = async (i) => {
      if (i.reason !== "interrupted") return release(i);
      refused++;
      throw new Error("no connection");
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "stopped") await command(f, "cancel");
    };
    expect(await unproven(f)).toStrictEqual({ variant: "cancelled", runId: f.start.runId });
    const { startTime, closeTime } = await lab.handle(f).describe();
    if (!(closeTime && closeTime.getTime() - startTime.getTime() < 10 * 60_000)) expect.unreachable();
    if (!(refused > 1)) expect.unreachable();
  });

  // Why: the host told of the value only once. If the run forgets it when storage fails, the owner never learns of it.
  it("a shown value stays the reason when its turn can't be recorded and its journal can't be read", async () => {
    const f = fixture();
    const loss = {
      kind: "runtime_error",
      errorClass: "fatal",
      submissionPhase: "unknown",
      reason: "protected_value_shown",
    };
    f.fakes["session.runTurn.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", loss);
    };
    f.fakes["session.readJournal.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("unreadable", "journal_unavailable");
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "recovering") throw ApplicationFailure.nonRetryable("refused", "invalid_request");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("protected_value_shown", /protected value/));
  });

  // Why: a run goes on in a new history after some turns, and must not forget there that one of them left no journal.
  for (const known of [true, false])
    it(`a run cancelled in a later history ${known ? "returns its outcome" : "still knows of a turn without a journal"}`, async () => {
      const lab = await ownLab();
      const f = fixture();
      f.snapshot.values["run.turns_per_history"] = 1;
      keepWorking(f);
      nonNative(f);
      const last = known ? 2 : 3;
      const asked = Promise.withResolvers<void>();
      f.fakes["session.runTurn.v1"] = async (i) => {
        f.executions.push(i);
        if (f.executions.length === last) {
          await lab
            .handle(f)
            .signal("session.runCommand.v1", { kind: "cancel", projectId, causeRef: "stage_time_over" });
          await asked.promise;
          throw new CancelledFailure("cut off");
        }
        if (known || f.executions.length === 2) return completion(i, "continue");
        const lost = { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" };
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", lost);
      };
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
        const cut = f.executions.at(-1);
        if (!cut) expect.unreachable();
        if (f.executions.length !== last) return { variant: "missing", projectId, runId, logicalTurn };
        asked.resolve();
        const { journalRef: journalId, journalDigest: digest } = completion(cut);
        const loss = {
          kind: "runtime_error",
          errorClass: "fatal",
          submissionPhase: "unknown",
          reason: "stopped",
        } as const;
        const turn = { projectId, runId, logicalTurn, fence: cut.fence, batchId: cut.batchId };
        return { variant: "found", ...turn, journalId, digest, phase: "lost", loss };
      };
      if (known) {
        if ((await lab.run(f)).result.variant !== "cancelled") expect.unreachable();
      } else await expect(lab.run(f)).rejects.toSatisfy(endedWith("run_end_unproven", /isn't shown/));
      if (f.executions.length !== last) expect.unreachable();
    });

  // Why: the run that completes knows what an earlier history met only from what that one handed on. A turn that was lost
  // with its host is recovered in the same way as ever. One that was stopped may have shown a value that nobody told of.
  for (const first of ["was lost", "was stopped"] as const)
    it(`a run ${first === "was lost" ? "completes" : "doesn't count"} in a later history when a turn before ${first} without a journal`, async () => {
      const lab = await ownLab();
      const f = fixture();
      f.snapshot.values["run.turns_per_history"] = 1;
      const read = f.fakes["session.readTurn.v1"];
      if (!read) expect.unreachable();
      keepWorking(f);
      nonNative(f);
      const goesOn = f.fakes["session.readTurn.v1"];
      if (!goesOn) expect.unreachable();
      f.fakes["session.readTurn.v1"] = async (i) => (f.executions.length === 3 ? read(i) : goesOn(i));
      const send = (kind: "stop" | "resume") =>
        lab.handle(f).signal("session.runCommand.v1", { kind, projectId, commandKey: crypto.randomUUID() });
      const asked = Promise.withResolvers<void>();
      f.fakes["session.runTurn.v1"] = async (i) => {
        f.executions.push(i);
        if (f.executions.length > 1) return completion(i, f.executions.length === 3 ? "result" : "continue");
        if (first === "was stopped") {
          await send("stop");
          await asked.promise;
          throw new CancelledFailure("cut off");
        }
        const lost = { kind: "process_killed", errorClass: "transient", submissionPhase: "submitted", reason: "lost" };
        throw ApplicationFailure.nonRetryable("lost", "turn_lost", lost);
      };
      f.fakes["session.readJournal.v1"] = async ({ projectId, runId, logicalTurn }) => {
        asked.resolve();
        return { variant: "missing", projectId, runId, logicalTurn };
      };
      f.hooks.transition = async (i) => {
        if (i.toState === "stopped") await send("resume");
      };
      if (first === "was lost") {
        if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
      } else await expect(lab.run(f)).rejects.toSatisfy(endedWith("run_end_unproven", /isn't shown/));
      if (f.executions.length !== 3) expect.unreachable();
    });

  // Why: control owns the deadline decision even when its clock lags behind workflow time.
  it("backs off when a deadline check still returns open", async () => {
    const f = fixture();
    askFirst(f);
    let checks = 0;
    f.fakes["messaging.resolveWait.v1"] = async ({ operation }) =>
      operation.variant === "deadline" && ++checks === 2
        ? { variant: "answered", askId: "ask", answerMessageId: "answer" }
        : { variant: "open", askId: "ask", target: { variant: "agent", deadline: at } };
    const { histories } = await lab.run(f);
    if (checks !== 2) expect.unreachable();
    if (!histories[0]?.events?.some((e) => Number(e.timerStartedEventAttributes?.startToFireTimeout?.seconds) === 1))
      expect.unreachable();
  });

  // A lost reply can mean that the first worker finished cleanup. Its replacement can prove absence.
  it("retries cleanup twice before returning the completed run", async () => {
    const f = fixture();
    const asked: string[] = [];
    f.fakes["session.teardown.v1"] = async (request) => {
      if (f.releases.some((r) => r.reason === "ended")) expect.unreachable();
      asked.push(JSON.stringify(request));
      if (asked.length < 3) throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
      return { sessionId: request.sessionId, disposition: "absent" };
    };
    const { histories, result } = await lab.run(f);
    if (result.variant !== "completed") expect.unreachable();
    if (asked.length !== 3) expect.unreachable();
    if (new Set(asked).size !== 1) expect.unreachable();
    if (f.commits.length !== 1) expect.unreachable();
    if (summarySchedules(histories[0] ?? {}).length !== 1) expect.unreachable();
  });

  // Even a committed result cannot let a following stage start on a host that may still be occupied.
  for (const stalled of [false, true])
    it(`a completed run reports unproved cleanup when teardown ${stalled ? "stalls" : "fails"}`, async () => {
      const f = fixture();
      let calls = 0;
      f.fakes["session.teardown.v1"] = async () => {
        calls++;
        if (stalled) throw ApplicationFailure.create({ message: "offline", nextRetryDelay: "1 hour" });
        throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
      };
      expect(await unproven(f)).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "result" });
      expect(calls).toBe(stalled ? 1 : 3);
      if (f.releases.some((r) => r.reason === "ended")) expect.unreachable();
      const { startTime, closeTime } = await lab.handle(f).describe();
      if (!(closeTime && closeTime.getTime() - startTime.getTime() < 3 * 60_000)) expect.unreachable();
      await assertNoSummary(f);
    });

  // An early resume must not skip the failed teardown of the session it replaces.
  it("persistent cleanup failure blocks a queued resume", async () => {
    const f = fixture();
    cutOff(f, "lost", () => command(f, "stop"));
    f.hooks.transition = async ({ toState }) => {
      if (toState === "stopped") await command(f, "resume");
    };
    f.fakes["session.teardown.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("cleanup_failed", /cleanup/, true));
    if (f.releases.some((r) => r.reason === "interrupted")) expect.unreachable();
    if (f.executions.length !== 1) expect.unreachable();
    const history = await lab.handle(f).fetchHistory();
    if (
      history.events?.filter(
        (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.provision.v1",
      ).length !== 1
    )
      expect.unreachable();
  });

  // Recovery can keep its slot. That grant says nothing about the previous sandbox.
  it("recovery waits for cleanup of the lost attempt before provisioning again", async () => {
    const f = fixture();
    loseTurn(f);
    const provision = f.fakes["session.provision.v1"];
    if (!provision) expect.unreachable();
    const calls: string[] = [];
    f.fakes["session.provision.v1"] = async (receipt) => {
      calls.push("open");
      return provision(receipt);
    };
    f.fakes["session.teardown.v1"] = async ({ sessionId }) => {
      calls.push("close");
      if (calls.length < 4) throw ApplicationFailure.nonRetryable("failed", "cleanup_failed");
      return { sessionId, disposition: "removed" };
    };
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    expect(calls).toStrictEqual(["open", "close", "close", "close", "open", "close"]);
  });

  // Why: the host can go away more than once. Asking again costs no recovery, and a seal still counts at the limit.
  for (const sealed of [true, false])
    it(`the host returns after two outages with ${sealed ? "a seal at the recovery limit" : "an unfinished turn"}`, async () => {
      const f = fixture();
      loseTurn(f, sealed);
      f.snapshot.values["run.max_recoveries"] = sealed ? 0 : 1;
      const read = f.fakes["session.readJournal.v1"];
      if (!read) expect.unreachable();
      const requests: JournalRequest[] = [];
      f.fakes["session.readJournal.v1"] = async (input) => {
        requests.push(input);
        if (requests.length === 1) throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
        if (requests.length === 2) throw ApplicationFailure.nonRetryable("offline", "host_unreachable");
        return read(input);
      };
      const { result, histories } = await lab.run(f);
      if (result.variant !== "completed") expect.unreachable();
      const [first, again, last] = requests;
      if (!(first && requests.length === 3)) expect.unreachable();
      expect(again).toStrictEqual(first);
      expect(last).toStrictEqual(first);
      expect<unknown>(first.originalAttemptId).toBe(f.executions[0]?.fence.attemptId);
      if (first.fence.generation !== 2) expect.unreachable();
      expect(f.executions.length).toBe(sealed ? 1 : 2);
      expect(f.executions[1]?.possiblySeen).toBe(sealed ? undefined : true);
      if (f.commits.length !== 1) expect.unreachable();
      expect(f.commits[0]?.fence).toStrictEqual(first.fence);
      expect<unknown>(f.commits[0]?.logicalTurn.logicalTurnSeq).toBe(sealed ? 1 : 2);
      const reads = histories[0]?.events
        ?.flatMap((e) => e.activityTaskScheduledEventAttributes ?? [])
        .filter((a) => a.activityType?.name === "session.readJournal.v1");
      if (reads?.length !== 3) expect.unreachable();
      for (const call of reads) {
        if (call.retryPolicy?.maximumAttempts !== 5) expect.unreachable();
        if (!(Number(call.scheduleToCloseTimeout?.seconds) > 0 && Number(call.scheduleToCloseTimeout?.seconds) <= 60))
          expect.unreachable();
      }
    });

  // Why: a transient error that the host didn't classify used to get five attempts.
  it("an unknown journal error can recover on the fifth attempt", async () => {
    const f = fixture();
    loseTurn(f, true);
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    let attempts = 0;
    f.fakes["session.readJournal.v1"] = async (input) => {
      if (++attempts < 5) throw new Error("socket hang up");
      return read(input);
    };
    if ((await lab.run(f)).result.variant !== "completed") expect.unreachable();
    if (attempts !== 5) expect.unreachable();
    if (f.executions.length !== 1) expect.unreachable();
    if (f.commits.length !== 1) expect.unreachable();
  });

  it("commits a sealed result when the journal returns after the five-minute recovery window", async () => {
    const f = fixture();
    loseTurn(f, true);
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    let since: number | undefined;
    f.fakes["session.readJournal.v1"] = async (input) => {
      const now = await lab.env.currentTimeMs();
      since ??= now;
      if (now - since < 300_000) throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
      return read(input);
    };
    expect((await lab.run(f)).result.variant).toBe("completed");
    expect(f.executions).toHaveLength(1);
    expect(f.commits).toHaveLength(1);
  });

  it("rethrows WorkerShutdown after five reschedules of one call", async () => {
    const f = fixture();
    let attempts = 0;
    f.fakes["session.reserveTurn.v1"] = async () => {
      if (++attempts > 6) throw ApplicationFailure.nonRetryable("too many attempts", "limit");
      throw ApplicationFailure.nonRetryable("shutdown", "WorkerShutdown");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("WorkerShutdown", /shutdown/));
    expect(attempts).toBe(6);
  });

  it("waits and reads the journal again after WorkerShutdown exhausts the reschedules", async () => {
    const f = fixture();
    loseTurn(f, true);
    const read = f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    let reads = 0;
    f.fakes["session.readJournal.v1"] = async (input) => {
      if (++reads <= 6) throw ApplicationFailure.nonRetryable("shutdown", "WorkerShutdown");
      return read(input);
    };
    const { result, histories } = await lab.run(f);
    expect(result.variant).toBe("completed");
    expect(reads).toBe(7);
    expect(
      histories[0]?.events?.some((e) => Number(e.timerStartedEventAttributes?.startToFireTimeout?.seconds) === 5),
    ).toBe(true);
  });

  it("gives back the slot after sixty waits for a reserved turn", async () => {
    const f = fixture();
    let attempts = 0;
    f.fakes["session.reserveTurn.v1"] = async () => {
      if (++attempts > 61) throw ApplicationFailure.nonRetryable("too many attempts", "limit");
      throw ApplicationFailure.nonRetryable("IDEMPOTENCY_CONFLICT: turn_already_reserved", "IDEMPOTENCY_CONFLICT");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("IDEMPOTENCY_CONFLICT", /turn_already_reserved/));
    expect(attempts).toBe(61);
    expect(f.releases.at(-1)).toMatchObject({ reason: "interrupted", reservationIds: ["slot"] });
  });

  // Why: an inaccessible journal cannot authorize native resume, fresh execution or a successor.
  it("exhausts recovery after five minutes when the journal host disappears", async () => {
    const f = fixture("unreachable");
    f.snapshot.values["spend.hard_cap"] = { variant: "tokens", limit: 1 };
    loseTurn(f, undefined, { beforeInput: true });
    const fences = fencesOf(f);
    f.hooks.transition = async (i) => {
      if (i.toState === "recovering") lab.stopHost();
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("journal_unread", /last turn/, true));
    if (f.abandonments[0]?.event !== "failover_fresh_session") expect.unreachable();
    if (f.abandonments[0]?.notLaunched !== undefined) expect.unreachable();
    expect(states(f).at(-1)).toBe("failed");
    if (f.releases.some((r) => r.reason === "ended")) expect.unreachable();
    const { startTime, closeTime } = await lab.handle(f).describe();
    if (!closeTime) expect.unreachable();
    const elapsed = closeTime.getTime() - startTime.getTime();
    if (!(elapsed >= 300_000 && elapsed < 315_000)) expect.unreachable(String(elapsed));
    expect(fences).toStrictEqual(["new_attempt", "new_attempt", "stop"]);
    if (f.executions.length !== 1) expect.unreachable();
    if (f.commits.length !== 0) expect.unreachable();
    await assertNoSummary(f);
  });

  // Why: giving up the turn can reveal a stored checkpoint even if the host never answers.
  it("a stored result wins when the journal wait expires", async () => {
    const f = fixture();
    loseTurn(f);
    winner(f);
    f.fakes["session.readTurn.v1"] = async (input) => ({
      ...input,
      turnOutcome: "result",
      resultRef: "stored",
      askIds: [],
      failureObservations: [],
      checkIns: [],
    });
    f.fakes["session.readJournal.v1"] = async () => {
      throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
    };
    const { result } = await lab.run(f);
    expect(result).toStrictEqual({ variant: "completed", runId: f.start.runId, resultRef: "stored" });
    if (f.executions.length !== 1) expect.unreachable();
    if (f.commits.length !== 0) expect.unreachable();
  });

  // Why: a stop can interrupt the read or its retry timer. A resume must never repeat work that was already sealed.
  for (const when of ["during a journal read", "between journal reads"])
    it(`a stop ${when} keeps a sealed result on resume`, async () => {
      const f = fixture();
      loseTurn(f, true);
      const read = f.fakes["session.readJournal.v1"];
      if (!read) expect.unreachable();
      const retry = Promise.withResolvers<void>();
      let reads = 0;
      f.fakes["session.readJournal.v1"] = async (input) => {
        if (++reads === 1) {
          if (when === "during a journal read") {
            await command(f, "stop");
            await retry.promise;
          }
          throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
        }
        retry.resolve();
        return read(input);
      };
      f.hooks.transition = async (i) => {
        if (i.toState === "stopped") await command(f, "resume");
      };
      const { result, histories } = await lab.run(f, async () => {
        if (when !== "between journal reads") return;
        // Time skipping is locked until this callback returns. Stop only once the retry timer is in history.
        await lab.env.idle();
        const { events } = await lab.handle(f).fetchHistory();
        if (events?.some((e) => Number(e.timerStartedEventAttributes?.startToFireTimeout?.seconds) === 5))
          return command(f, "stop");
        expect.unreachable("No journal retry timer");
      });
      if (result.variant !== "completed") expect.unreachable();
      if (!states(f).includes("stopped")) expect.unreachable();
      const events = histories[0]?.events ?? [];
      const finalRead = events.findLast(
        (e) => e.activityTaskScheduledEventAttributes?.activityType?.name === "session.readJournal.v1",
      );
      const task = finalRead?.activityTaskScheduledEventAttributes?.workflowTaskCompletedEventId;
      if (
        !(
          task &&
          events.some(
            (e) =>
              e.timerStartedEventAttributes?.workflowTaskCompletedEventId?.equals(task) &&
              e.timerStartedEventAttributes.startToFireTimeout?.seconds?.equals(120),
          )
        )
      )
        expect.unreachable();
      if (reads !== 2) expect.unreachable();
      if (f.executions.length !== 1) expect.unreachable();
      if (f.abandonments.length !== 0) expect.unreachable();
      expect<unknown>(f.commits.map((c) => c.logicalTurn.logicalTurnSeq)).toStrictEqual([1]);
    });

  // Why: the stage deadline comes as a cancel. The run must leave the read and still check the turn before fencing it.
  it("a stage cancel interrupts a pending journal retry without claiming a safe end", async () => {
    const f = fixture();
    loseTurn(f);
    const cancelled = Promise.withResolvers<void>();
    f.hooks.transition = async (i) => {
      if (i.toState === "cancelled") cancelled.resolve();
    };
    let reads = 0;
    let interrupted = false;
    f.fakes["session.readJournal.v1"] = async () => {
      if (++reads === 2) {
        await giveUp(f);
        await cancelled.promise;
        interrupted = true;
      }
      throw ApplicationFailure.nonRetryable("offline", "journal_unavailable");
    };
    expect(await unproven(f)).toStrictEqual({ variant: "cancelled", runId: f.start.runId });
    if (!interrupted) expect.unreachable();
    if (reads !== 3) expect.unreachable();
    if (f.abandonments[0]?.event !== "stop_or_cancel") expect.unreachable();
    if (f.executions.length !== 1) expect.unreachable();
  });

  // Why: a different binding cannot become this turn's by waiting for the host.
  it("a permanent journal refusal ends recovery at once", async () => {
    const f = fixture();
    loseTurn(f);
    let reads = 0;
    f.fakes["session.readJournal.v1"] = async () => {
      reads++;
      throw ApplicationFailure.nonRetryable("changed", "journal_scope");
    };
    await expect(lab.run(f)).rejects.toSatisfy(endedWith("journal_scope", /changed/));
    if (reads !== 1) expect.unreachable();
    if (f.executions.length !== 1) expect.unreachable();
  });

  // Why: a winning commit can open an ask while a stop is being applied.
  it("drains committed asks before new work after resume", async () => {
    const f = fixture();
    winner(f, "waiting_for");
    let resolved = false;
    f.fakes["messaging.resolveWait.v1"] = async () => {
      resolved = true;
      return { variant: "answered", askId: "ask", answerMessageId: "answer" };
    };
    f.hooks.transition = async (i) => {
      if (i.toState === "in_turn" && !resolved && f.transitions.filter((t) => t.toState === "in_turn").length === 1)
        await command(f, "stop");
      if (i.toState === "stopped") await command(f, "resume");
    };
    await lab.run(f);
    if (!resolved) expect.unreachable();
  });
});
