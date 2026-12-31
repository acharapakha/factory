import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import { type Fence, type ReviewAnswer, type TurnCommit, validateRunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { AllActivities } from "@acharapakha/factory-contracts/temporal";
import { compareAgents } from "@acharapakha/factory-features/session/activities/host";
import * as db from "@acharapakha/factory-platform-db";
import { resolveTestSettings } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/activity";
import { head, lost, untrusted } from "./control-lab.ts";
import { type Project, project, steps } from "./control-memory.ts";
import { at, fixture, Lab } from "./harness.ts";

const races = 50;
const lab = new Lab();

const refused = (type: string) => ({ type, nonRetryable: true });
const turnsOf = ({ memory }: Project) => memory.turnRows();
function answer<N extends keyof AllActivities>({ answers }: Project, name: N) {
  const inputs = answers.filter((a) => a.name === name);
  if (!inputs.length) expect.unreachable(`${name} was not called`);
  return inputs.map((a) => a.input as Parameters<AllActivities[N]>[0]);
}
/** Walks the causes: the run ended because a call failed for good with this type. */
async function endsBy(run: Promise<unknown>, type: string) {
  try {
    await run;
  } catch (error) {
    for (let e = error; e instanceof Error; e = e.cause) if (e instanceof ApplicationFailure && e.type === type) return;
    throw error;
  }
  expect.unreachable(`Expected the run to fail with ${type}`);
}
async function events({ context, f }: Project) {
  const page = await db.readLedger(context, 0, 100);
  return page.flatMap(({ aggregate, body }) =>
    aggregate.id === f.start.runId && "statement" in body ? [JSON.parse(body.statement).type] : [],
  );
}

describe("control", () => {
  beforeAll(() => lab.open());

  afterAll(() => lab.env.teardown());

  // Why: this is the only path that turns the agent's commit into a stored result, and every answer may be lost once.
  it("a run fences, reserves, takes a turn, commits it once and ends", async () => {
    const p = await project();
    const { result } = await lab.run(p.f);
    if (!(result.variant === "completed")) expect.unreachable();
    if (p.f.executions.length !== 1) expect.unreachable();
    const [row, ...others] = await turnsOf(p);
    expect([row?.seq, row?.reserved, others.length]).toStrictEqual([1, false, 0]);
    expect(await events(p)).toStrictEqual([
      "slots_granted",
      "sandbox_ready",
      "admit_requested",
      "turn_reserved",
      "turn_committed",
      "task_result_submitted",
    ]);
    const summary = await db.readChangeSummary(p.context, p.f.start.itemId, head);
    if (summary?.headRevision !== head) expect.unreachable();
    // The ticket was untrusted, so the result is too.
    const [stored] = await p.memory.checkpointLabels();
    expect(stored?.labels).toStrictEqual(untrusted);
  });

  // The control lab redelivers every request. Its provider has no price, so only a token limit lets it start.
  for (const mode of ["tokens", "missing", "money", "outage"] as const)
    it(`a stored limit checks each turn once (${mode})`, async () => {
      const p = await project();
      const { snapshot, start, executions, fakes } = p.f;
      const cap =
        mode === "money"
          ? ({ variant: "money", limit: { amount: "1", currency: "USD" } } as const)
          : ({ variant: "tokens", limit: 3 } as const);
      const saved = await db.recordSnapshot(
        p.context,
        {
          workflowId: "turn-settings",
          effectSeq: 1,
          machineId: "machine",
          resolvedAt: at,
          labels: snapshot.snapshotRef.labels,
          provenanceRef: "settings",
        },
        { scope: { projectId: start.projectId }, applyPoint: "next_turn" },
        () => resolveTestSettings({ project: { revision: 1, values: { "spend.hard_cap": cap } } }),
      );
      snapshot.snapshotRef = saved.snapshotRef;
      snapshot.snapshotHash = saved.snapshotHash;
      snapshot.values["spend.hard_cap"] = cap;
      if (mode === "outage") {
        // The check failed before storage. A later run of the same item must still be able to work.
        const earlier = {
          start: { ...start, runId: fixture().start.runId },
          fakes: {
            ...fakes,
            "session.meterTurn.v1": async () => {
              throw new Error("storage unavailable");
            },
          },
        };
        await endsBy(lab.run(earlier), "spend_unknown");
        if (executions.length !== 0) expect.unreachable();
        expect(await p.memory.decisions()).toStrictEqual([]);
        expect((await db.readTogether(p.context, (read) => read.projectSpendRows())).attempts).toStrictEqual([]);
        if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
        expect<unknown>(executions.length).toBe(1);
        return;
      }
      fakes["session.runTurn.v1"] = async (input) => {
        executions.push(input);
        if (mode === "tokens")
          await db.recordTurnUsage(p.context, {
            runId: start.runId,
            generation: input.fence.generation,
            turn: input.logicalTurn.logicalTurnSeq,
            newInputTokens: 1,
            cachedInputTokens: 1,
            outputTokens: 1,
          });
        return p.host.seal(input, { turnOutcome: executions.length === 1 ? "continue" : "result", wipCommit: head })
          .result;
      };
      const refusal = mode === "tokens" ? "spend_limit" : "spend_unknown";
      await endsBy(lab.run(p.f), refusal);
      expect(executions.length).toBe(mode === "money" ? 0 : 1);
      const decisions = await p.memory.decisions();
      expect(decisions.map((row) => row.decision)).toStrictEqual(mode === "money" ? [refusal] : ["allow", refusal]);
      if (!(await turnsOf(p)).every((row) => !row.reserved)) expect.unreachable();
    });

  // Why: running a finished turn again costs money and can change the result.
  it("a journal sealed before the crash is committed by the next attempt and not run again", async () => {
    const p = await project();
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      await p.readTicket();
      p.host.seal(execution, { wipCommit: head });
      return lost();
    };
    const { result } = await lab.run(p.f);
    if (result.variant !== "completed") expect.unreachable();
    if (p.f.executions.length !== 1) expect.unreachable();
    const [row, ...others] = await turnsOf(p);
    expect([row?.seq, row?.generation, row?.reserved, others.length]).toStrictEqual([1, 2, false, 0]);
    if (!(await db.readChangeSummary(p.context, p.f.start.itemId, head))) expect.unreachable();
  });

  // Why: the lost attempt may have changed files, so nobody may take the second try for the first one.
  it("a turn lost without a finished journal is given up with its reason and starts again marked", async () => {
    const p = await project();
    const run = p.f.fakes["session.runTurn.v1"];
    if (!run) expect.unreachable();
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      if (p.f.executions.length) return run(execution);
      p.f.executions.push(execution);
      return lost();
    };
    const { result } = await lab.run(p.f);
    if (result.variant !== "completed") expect.unreachable();
    expect(p.f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.fence.generation, e.possiblySeen])).toStrictEqual(
      [
        [1, 1, false],
        [2, 2, true],
      ],
    );
    expect(
      (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    ).toStrictEqual([
      [1, false, "fresh_rehydration", false],
      [2, false, null, true],
    ]);
    expect((await events(p)).slice(3, 7)).toStrictEqual([
      "turn_reserved",
      "turn_lost",
      "attempt_started",
      "turn_committed",
    ]);
  });

  it("runner shutdown during a turn recovers under a new fence and the next run gets a turn", async () => {
    const p = await project();
    const { f, context } = p;
    const run = f.fakes["session.runTurn.v1"];
    const journal = f.fakes["session.readJournal.v1"];
    if (!(run && journal)) expect.unreachable();
    const shutdown = () =>
      ApplicationFailure.retryable(
        "Worker is shutting down and this activity did not complete in time",
        "WorkerShutdown",
      );
    f.fakes["session.runTurn.v1"] = async (execution) => {
      if (f.executions.length) return run(execution);
      f.executions.push(execution);
      throw shutdown();
    };
    let reads = 0;
    f.fakes["session.readJournal.v1"] = async (request) => {
      if (++reads <= 5) throw shutdown();
      return journal(request);
    };
    expect((await lab.run(f)).result.variant).toBe("completed");
    expect(reads).toBe(6);
    await lab.env.replay(`run/${f.start.runId}`);
    expect(f.executions.map(({ fence }) => fence.generation)).toStrictEqual([1, 2]);
    expect((await db.readRunState(context, f.start.runId))?.state.tag).toBe("completed");

    const { runId } = fixture().start;
    expect((await lab.run({ ...f, start: { ...f.start, runId } })).result.variant).toBe("completed");
    expect(Number(f.executions.at(-1)?.logicalTurn.logicalTurnSeq)).toBe(3);
    expect((await turnsOf(p)).map((row) => row.reserved)).toStrictEqual([false, false, false]);
  });

  // Why: a finished turn needs no recovery, so a spent limit must not throw it away. Unfinished work ends the run.
  it("at the recovery limit a sealed turn is still committed, and an unfinished one ends the run", async () => {
    for (const finished of [true, false]) {
      const p = await project();
      p.f.snapshot.values["run.max_recoveries"] = 0;
      p.f.fakes["session.runTurn.v1"] = async (execution) => {
        p.f.executions.push(execution);
        if (finished) p.host.seal(execution, { wipCommit: head });
        return lost();
      };
      if (finished) {
        if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
      } else {
        // The lost turn left no journal, so the run can't show what the agent saw in it.
        await endsBy(lab.run(p.f), "run_end_unproven");
        expect((await events(p)).at(-1)).toBe("recovery_exhausted");
      }
      if (p.f.executions.length !== 1) expect.unreachable();
      const [row] = await turnsOf(p);
      expect([row?.reserved, row?.checkpoint_id !== null]).toStrictEqual([false, finished]);
    }
  });

  // Why: what storage keeps of such a run must be ended too, with its token and its turn.
  it("a run that showed a protected value is stored as failed and leaves no reservation or live fence", async () => {
    const p = await project();
    const tokenState = () =>
      db.checkRunTokenBinding(
        p.context,
        answer(p, "session.bindRunToken.v1")[0] ?? expect.unreachable("no token was bound"),
      );
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      expect(await tokenState()).toBe("bound");
      throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
        ...{ kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown" },
        reason: "protected_value_shown",
      });
    };
    await endsBy(lab.run(p.f), "protected_value_shown");
    if (p.f.executions.length !== 1) expect.unreachable();
    expect((await events(p)).at(-1)).toBe("recovery_exhausted");
    const [row] = await turnsOf(p);
    expect([row?.reserved, row?.checkpoint_id]).toStrictEqual([false, null]);
    // The fence is no longer live, and the gateway refuses the token for that.
    expect(await tokenState()).toBe("attempt_superseded");
  });

  // Why: a worker that was only slow must not write into the run that replaced it.
  it("an attempt that comes late is refused everywhere and changes nothing", async () => {
    const p = await project();
    const run = p.f.fakes["session.runTurn.v1"];
    if (!run) expect.unreachable();
    let prepared: TurnCommit | undefined;
    let restore = () => {};
    const late = async (old: Fence, current: Fence) => {
      const { control } = p;
      const stale = refused("attempt_superseded");
      const [reservation] = answer(p, "session.reserveTurn.v1");
      const [token] = answer(p, "session.bindRunToken.v1");
      const [fencing] = answer(p, "session.fenceAttempt.v1");
      const [transition] = answer(p, "session.recordTransition.v1");
      const [first] = p.f.executions;
      if (!(reservation && token && fencing && transition && first && prepared)) expect.unreachable();
      const { logicalTurn, batchId } = first;
      const { result } = p.host.seal(first, { wipCommit: "c".repeat(40) });
      if (!(result.variant === "completed")) expect.unreachable();
      const { journalRef, journalDigest } = result;
      const facts = async () => [
        await turnsOf(p),
        await p.memory.summaryRows(),
        await db.readRunState(p.context, p.f.start.runId),
        await events(p),
      ];
      const beforeAll = await facts();
      await expect(control["session.reserveTurn.v1"](reservation)).rejects.toMatchObject(stale);
      await expect(control["session.bindRunToken.v1"](token)).rejects.toMatchObject(stale);
      for (const fence of [old, current])
        await expect(
          control["session.prepareCommit.v1"]({ logicalTurn, fence, batchId, journalRef, journalDigest }),
        ).rejects.toMatchObject(stale);
      const abandon = { logicalTurn, fence: old, event: "nothing_presented" } as const;
      await expect(control["session.abandonTurn.v1"](abandon)).rejects.toMatchObject(refused("IDEMPOTENCY_CONFLICT"));
      await expect(control["session.commitTurn.v1"](prepared)).rejects.toMatchObject(refused("IDEMPOTENCY_CONFLICT"));
      restore();
      await expect(control["session.commitTurn.v1"](prepared)).rejects.toMatchObject(stale);
      // These requests name no attempt. A repeat gets the first answer, and a new one must fit the stored state.
      expect(await control["session.fenceAttempt.v1"](fencing)).toStrictEqual(old);
      await expect(control["session.recordTransition.v1"]({ ...transition, effectSeq: 1000 })).rejects.toMatchObject(
        refused("stale_revision"),
      );
      const { checkpointId } = prepared;
      await expect(control["session.readTurn.v1"]({ logicalTurn, checkpointId })).rejects.toMatchObject(
        refused("invalid_request"),
      );
      expect(await facts()).toStrictEqual(beforeAll);
    };
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      const { logicalTurn, fence, batchId } = execution;
      if (p.f.executions.length === 0) {
        p.f.executions.push(execution);
        // It finished and prepared, but nobody can read its journal while it is replaced.
        const { result } = p.host.seal(execution, { wipCommit: head });
        if (!(result.variant === "completed")) expect.unreachable();
        const { journalRef, journalDigest } = result;
        prepared = await p.control["session.prepareCommit.v1"]({
          logicalTurn,
          fence,
          batchId,
          journalRef,
          journalDigest,
        });
        // Work that is given up must not count as the run's change.
        expect(await p.memory.summaryRows()).toStrictEqual([]);
        const journal = p.host.journals.get(journalRef) ?? expect.unreachable();
        const summary = p.host.summaries.get(journalRef) ?? expect.unreachable();
        restore = () => {
          p.host.journals.set(journalRef, journal);
          p.host.summaries.set(journalRef, summary);
        };
        p.host.journals.delete(journalRef);
        return lost();
      }
      const done = await run(execution);
      const [first] = p.f.executions;
      if (!first) expect.unreachable();
      await late(first.fence, fence);
      return done;
    };
    const { result } = await lab.run(p.f);
    if (result.variant !== "completed") expect.unreachable();
    expect((await turnsOf(p)).map((row) => row.checkpoint_id !== null)).toStrictEqual([false, true]);
  });

  // Why: the request doesn't say which command came, and a guess would record a stop as a cancel.
  it("a cancel during a turn is recorded as what the stored command says", async () => {
    const commandKey = crypto.randomUUID();
    const cancelled = Promise.withResolvers<void>();
    const p = await project({
      interruption: async (request) => {
        if (request.commandKey !== commandKey) return undefined;
        cancelled.resolve();
        return { type: "run_cancelled" };
      },
    });
    const { projectId } = p.f.start;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      await p.readTicket();
      const { causation: _, ...started } = answer(p, "session.recordTransition.v1").at(-1) ?? expect.unreachable();
      const unknown = { ...started, fromState: "in_turn", toState: "stopping", effectSeq: 1000 } as const;
      await expect(
        p.control["session.recordTransition.v1"]({ ...unknown, commandKey: crypto.randomUUID() }),
      ).rejects.toMatchObject(refused("invalid_request"));
      await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "cancel", commandKey });
      // Like a real host, it ends only once the workflow has asked it to, and its journal says how.
      await cancelled.promise;
      return p.host.seal(execution, { wipCommit: head }).result;
    };
    const { result } = await lab.run(p.f);
    if (result.variant !== "cancelled") expect.unreachable();
    expect((await events(p)).slice(-2)).toStrictEqual(["run_cancelled", "interrupt_confirmed"]);
    const [row] = await p.memory.turnRows().map(({ reserved, abandon_reason }) => ({ reserved, abandon_reason }));
    expect(row).toStrictEqual({ reserved: false, abandon_reason: "stop_or_cancel" });
  });

  // Why: the turn is finished and paid for, so a command that arrives before its commit must not make it run again.
  for (const command of ["stop", "revoke"] as const)
    for (const adopted of [false, true])
      it(`a ${command} before the commit of a ${adopted ? "taken over" : "finished"} turn comes after it`, async () => {
        const resumed = crypto.randomUUID();
        const p = await project({
          interruption: async ({ commandKey }) => {
            if (commandKey === resumed) return { type: "resume_explicit" };
            return command === "stop" ? { type: "stop_authorized" } : { type: "run_fenced", reason: "revoked" };
          },
        });
        const { projectId } = p.f.start;
        const send = () =>
          command === "stop"
            ? lab
                .handle(p.f)
                .signal("session.runCommand.v1", { projectId, kind: "stop", commandKey: crypto.randomUUID() })
            : lab.handle(p.f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" });
        p.f.fakes["session.runTurn.v1"] = async (execution) => {
          p.f.executions.push(execution);
          const { result } = p.host.seal(execution, { wipCommit: head });
          return adopted ? lost() : result;
        };
        const step = adopted ? "session.reserveTurn.v1" : "session.prepareCommit.v1";
        const run = p.f.fakes[step];
        const record = p.f.fakes["session.recordTransition.v1"];
        if (!(run && record)) expect.unreachable();
        const signalled = async (request: never) => {
          const output = await run(request);
          if (!adopted || "adoption" in request) await send();
          return output;
        };
        Reflect.set(p.f.fakes, step, signalled);
        p.f.fakes["session.recordTransition.v1"] = async (request) => {
          const receipt = await record(request);
          if (request.toState === "stopped")
            await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "resume", commandKey: resumed });
          return receipt;
        };
        const { result } = await lab.run(p.f);
        if (result.variant !== "completed") expect.unreachable();
        if (p.f.executions.length !== 1) expect.unreachable();
        const [row, ...others] = await turnsOf(p);
        expect([row?.seq, row?.reserved, others.length]).toStrictEqual([1, false, 0]);
        if (!row?.checkpoint_id) expect.unreachable();
        const told = command === "stop" ? "stop_authorized" : "run_fenced";
        expect((await events(p)).slice(-4)).toStrictEqual([
          "turn_committed",
          told,
          "resume_explicit",
          "task_result_submitted",
        ]);
      });

  // Why: control answers for a turn's journal only under a live fence. Read after the stop took the fence, the journal
  // would fail every stopped run, and nobody would learn of a protected value in it.
  // A journal that wasn't there yet is asked for once more when the resumed run ends, and control has to answer for the turn
  // that was given up long before.
  it("a stop during a turn reads the turn's journal while control still answers for it, and once more at the end", async () => {
    const stop = crypto.randomUUID();
    const p = await project({
      interruption: async ({ commandKey }) => ({ type: commandKey === stop ? "stop_authorized" : "resume_explicit" }),
    });
    const { projectId } = p.f.start;
    const send = (kind: "stop" | "resume", commandKey: string) =>
      lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind, commandKey });
    const read = p.f.fakes["session.readJournal.v1"];
    if (!read) expect.unreachable();
    const answers: string[] = [];
    const ended = Promise.withResolvers<void>();
    p.f.fakes["session.readJournal.v1"] = async (request) => {
      const journal = await read(request).finally(() => ended.resolve());
      answers.push(journal.variant);
      const [stopped] = p.f.executions;
      if (answers.length === 1 || !stopped) return journal;
      const { logicalTurn, fence, batchId } = stopped;
      expect([request.logicalTurn, request.originalAttemptId]).toStrictEqual([logicalTurn, fence.attemptId]);
      const { projectId, runId } = request;
      const turn = { projectId, runId, logicalTurn, fence, batchId, journalId: "journal", digest: digest("journal") };
      const loss = {
        kind: "runtime_error",
        errorClass: "fatal",
        submissionPhase: "unknown",
        reason: "stopped",
      } as const;
      return { variant: "found", ...turn, phase: "lost", loss };
    };
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      if (p.f.executions.length > 1) return p.host.seal(execution, { wipCommit: head }).result;
      await send("stop", stop);
      await send("resume", crypto.randomUUID());
      await ended.promise;
      return lost();
    };
    if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
    expect(answers).toStrictEqual(["missing", "missing"]);
    if (p.f.executions.length !== 2) expect.unreachable();
  });

  // Why: the stop of an update would interrupt a turn that begins after its last look for running agents.
  it("a run with a slot from before an update begins its turn only once the update is over", async () => {
    let begun = false;
    const p = await project({}, () => begun);
    const { "scheduling.admit.v1": admit, "session.reserveTurn.v1": reserve, "session.runTurn.v1": turn } = p.f.fakes;
    if (!admit || !reserve || !turn) expect.unreachable();
    p.f.fakes["scheduling.admit.v1"] = async (request) => {
      const slot = await admit(request);
      begun = true;
      return slot;
    };
    let held = 0;
    p.f.fakes["session.reserveTurn.v1"] = async (request) => {
      try {
        return await reserve(request);
      } catch (error) {
        expect(error).toMatchObject({ code: "update_begun" });
        if (++held === 2) begun = false;
        throw error;
      }
    };
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      expect(begun).toBe(false);
      return turn(execution);
    };
    expect((await lab.run(p.f)).result.variant).toBe("completed");
    expect([held, p.f.executions.length]).toStrictEqual([2, 1]);
  });

  // Why: storage can be fenced before the workflow hears of it. The result can't be stored then, and a resume would
  // do the work again.
  it("a run whose finished turn can't be committed any more ends and says why", async () => {
    const p = await project({ interruption: async () => ({ type: "run_fenced", reason: "revoked" }) });
    const { projectId, runId } = p.f.start;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      p.host.seal(execution, { wipCommit: head });
      return lost();
    };
    const reserve = p.f.fakes["session.reserveTurn.v1"];
    if (!reserve) expect.unreachable();
    p.f.fakes["session.reserveTurn.v1"] = async (request) => {
      const turn = await reserve(request);
      if (request.adoption) {
        const fenced = { variant: "fence", fenceReason: "revoked", projectId, runId } as const;
        await p.control["session.fenceAttempt.v1"]({ ...fenced, requestId: crypto.randomUUID() });
        await lab.handle(p.f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" });
      }
      return turn;
    };
    await endsBy(lab.run(p.f), "attempt_superseded");
    if (p.f.executions.length !== 1) expect.unreachable();
    const rows = await turnsOf(p);
    expect(rows.map((row) => [row.reserved, row.abandon_reason, row.checkpoint_id])).toStrictEqual([
      [false, "stop_or_cancel", null],
    ]);
  });

  // Why: what a reviewer said has to be about the change it was started for, and must be there as soon as its run is over.
  it("a review's answer is stored with its turn, and one about another change ends the run", async () => {
    const review = { baseRevision: "c".repeat(40), diffDigest: digest("diff"), journalId: `journal-${"d".repeat(64)}` };
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision: "a".repeat(40),
      diffDigest: review.diffDigest,
      answer: "ask_owner",
      summary: "It refuses an empty name.",
      reasons: [{ code: "weaker_test", text: "The test checks less.", paths: ["name.test.js"] }],
      lookedAt: ["name.js"],
    };
    for (const given of [answer, undefined, { ...answer, headRevision: head }]) {
      const p = await project();
      const { itemId, runId } = p.f.start;
      const stored = () => db.readTogether(p.context, (read) => read.review(itemId));
      expect(await stored()).toBe(null);
      p.launch.review = review;
      p.f.fakes["session.runTurn.v1"] = async (execution) => {
        p.f.executions.push(execution);
        expect((await stored())?.answer).toStrictEqual(null);
        return p.host.seal(execution, {}, given).result;
      };
      const wrong = given !== undefined && given !== answer;
      if (wrong) await endsBy(lab.run(p.f), "invalid_request");
      else if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
      const { phase, traversalId, ...rest } = (await stored()) ?? expect.unreachable();
      expect(traversalId).toBe(p.f.start.traversalId);
      expect(rest).toStrictEqual({
        runId,
        headRevision: answer.headRevision,
        answer: given === answer ? answer : null,
      });
      // A run that ends with an error keeps its phase.
      expect(phase).toBe(wrong ? "in_turn" : "completed");
    }
  });

  // Why: a disk may be slow or restart, but a file that never comes must not hold the run and its slot for ever.
  for (const file of ["journal", "summary"] as const)
    it(`a ${file} that comes late is committed, and one that never comes ends the run`, async () => {
      for (const missing of [3, Number.POSITIVE_INFINITY]) {
        let reads = 0;
        const late = <T>(kind: typeof file, value: T) => (kind === file && ++reads <= missing ? undefined : value);
        const p: Project = await project({
          files: {
            readJournal: async (id) => late("journal", p.host.journals.get(id)),
            readSummary: async (id) => late("summary", p.host.summaries.get(id)),
            readResult: async () => undefined,
            readAnswer: async () => undefined,
          },
        });
        if (missing === 3) {
          if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
        } else await endsBy(lab.run(p.f), `${file}_not_found`);
        if (!(reads > 3 && reads < 30)) expect.unreachable(`read ${reads} times`);
        if (p.f.executions.length !== 1) expect.unreachable();
        const [row] = await turnsOf(p);
        expect(row?.checkpoint_id !== null).toBe(missing === 3);
        if (missing !== 3) if (!p.f.releases.length) expect.unreachable();
        // The error ends the run, but only its fence can take the gateway away from the sandbox.
        expect(p.memory.liveTokens(p.f.start.runId)).toBe(0);
      }
    });

  // Why: an outage of the store says nothing about the file, and one miss before a long break is no search.
  it("only repeated misses count as a missing file, not read errors or a break", async () => {
    let reads = 0;
    const p: Project = await project({
      files: {
        readJournal: async (id) => {
          // One miss, an outage of more than ten minutes, one more miss, and then the file.
          reads++;
          if (reads > 1 && reads < 18) throw new Error("store is away");
          return reads === 1 || reads === 18 ? undefined : p.host.journals.get(id);
        },
        readSummary: async (id) => p.host.summaries.get(id),
        readResult: async () => undefined,
        readAnswer: async () => undefined,
      },
    });
    if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
    if (!(reads > 18)) expect.unreachable();
    if (p.f.executions.length !== 1) expect.unreachable();
  });

  // Both runs use the same assignment. Storage must revoke the first token and issue a new turn number.
  it("a switch closes the first writer before the next provider commits", async () => {
    const p = await project();
    const { f } = p;
    const { provider, profileId, ...base } = f.start;
    const start = { ...base, role: "lead" };
    const chain = [profileId, "other"];
    f.snapshot.values["project.bindings.{role}"].lead = { chain };
    const execute = f.fakes["session.runTurn.v1"];
    if (!execute) expect.unreachable();
    f.fakes["session.workerStatus.v1"] = async (input) => ({
      ...input,
      profiles: chain.map((id) => ({
        variant: "ready",
        profileId: id,
        provider: id === profileId ? provider : "codex",
        providerAccountRef: "account",
        pollQuota: false,
        adapterVersion: "1",
        cliVersion: "1",
        cliDigest: digest("cli"),
        configDigest: digest(id),
      })),
    });
    f.fakes["session.runTurn.v1"] = async ({ logicalTurn, fence }) => ({
      variant: "limit_hit",
      kind: "quota",
      logicalTurn,
      fence,
    });
    const first = await lab.run({ start, fakes: f.fakes });
    expect(first.result).toStrictEqual({ variant: "superseded", runId: start.runId, cause: "failover_decided" });
    const [token] = answer(p, "session.bindRunToken.v1");
    if (!token) expect.unreachable();
    expect(await db.checkRunTokenBinding(p.context, token)).toBe("attempt_superseded");
    f.fakes["session.runTurn.v1"] = execute;
    f.fakes["scheduling.chooseProfile.v1"] = async () => ({
      variant: "selected",
      profileId: "other",
      provider: "codex",
      providerAccountRef: "account",
      skipped: [],
    });
    const balance = f.fakes["usage.quotaState.v1"];
    if (!balance) expect.unreachable();
    f.fakes["usage.quotaState.v1"] = async (account) => ({ ...(await balance(account)), ...account });
    const runId: string = crypto.randomUUID();
    if (!validateRunId(runId)) expect.unreachable();
    const replacement = await lab.run({
      start: { ...start, runId, predecessor: { runId: start.runId, reason: "failover" } },
      fakes: f.fakes,
    });
    if (replacement.result.variant !== "completed") expect.unreachable();
    if (f.executions[0]?.possiblySeen !== true) expect.unreachable();
    expect(
      (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    ).toStrictEqual([
      [1, false, "failover_fresh_session", false],
      [2, false, null, true],
    ]);
  });

  // Why: a plan limit is an ordinary pause. Its turn may have changed files, so the next one has to know.
  it("after a plan limit the run waits for the reset, starts a new turn and commits it", async () => {
    const p = await project();
    const run = p.f.fakes["session.runTurn.v1"];
    if (!run) expect.unreachable();
    const time = () => lab.env.currentTimeMs();
    const resets = (await time()) + 3 * 60 * 60_000;
    p.f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 1 });
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      if (p.f.executions.length) {
        if (!((await time()) >= resets)) expect.unreachable();
        return run(execution);
      }
      p.f.executions.push(execution);
      const { logicalTurn, fence } = execution;
      return { variant: "limit_hit", kind: "rate", logicalTurn, fence, resetsAt: new Date(resets).toISOString() };
    };
    const { result } = await lab.run(p.f);
    if (result.variant !== "completed") expect.unreachable();
    expect<unknown>(p.f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.possiblySeen])).toStrictEqual([
      [1, false],
      [2, true],
    ]);
    expect(
      (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    ).toStrictEqual([
      [1, false, "fresh_rehydration", false],
      [2, false, null, true],
    ]);
    expect((await events(p)).slice(3)).toStrictEqual([
      "turn_reserved",
      "turn_abandoned",
      "binding_exhausted",
      "quota_reset",
      "admit_requested",
      "turn_reserved",
      "turn_committed",
      "task_result_submitted",
    ]);
  });

  // Why: a reply can be lost after the write. By then the files, the command and the run's old state may be gone.
  it("every repeated call gets its first answer after the run has moved on and its files are gone", async () => {
    let known = true;
    const stop = crypto.randomUUID();
    const p = await project({
      interruption: async ({ commandKey }) => {
        if (!known) return undefined;
        return commandKey === stop ? { type: "stop_authorized" } : { type: "resume_explicit" };
      },
    });
    const { projectId } = p.f.start;
    const record = p.f.fakes["session.recordTransition.v1"];
    if (!record) expect.unreachable();
    p.f.fakes["session.recordTransition.v1"] = async (request) => {
      const receipt = await record(request);
      const send = (kind: "stop" | "resume", commandKey: string) =>
        lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind, commandKey });
      if (request.toState === "idle" && request.fromState === "in_turn" && turns === 1) await send("stop", stop);
      if (request.toState === "stopped") await send("resume", crypto.randomUUID());
      return receipt;
    };
    let turns = 0;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      if (++turns === 1) return p.host.seal(execution, { turnOutcome: "continue", wipCommit: head }).result;
      const { result } = p.host.seal(execution, { wipCommit: head });
      return turns === 2 ? lost() : result;
    };
    const repeat = async () => {
      if (p.f.executions.length !== 2) expect.unreachable();
      p.host.journals.clear();
      p.host.summaries.clear();
      known = false;
      const repeated = [
        "session.recordTransition.v1",
        "session.commitTurn.v1",
        "session.reserveTurn.v1",
        "session.fenceAttempt.v1",
        "session.readTurn.v1",
      ];
      const current = (await db.readRunState(p.context, p.f.start.runId))?.fence;
      let adoptions = 0;
      let commands = 0;
      for (const { name, input, output } of [...p.answers]) {
        if (!repeated.includes(name) || !input || typeof input !== "object") continue;
        // A call of a replaced attempt is refused instead.
        if ("fence" in input && !isDeepStrictEqual(input.fence, current)) continue;
        const run: (input: unknown) => Promise<unknown> = Reflect.get(p.control, name);
        expect(await run(input), name).toStrictEqual(output);
        if ("adoption" in input) adoptions++;
        if ("commandKey" in input) commands++;
      }
      expect([adoptions, commands]).toStrictEqual([1, 2]);
    };
    // The run is over then, but its last attempt still counts. After its last fence each of these calls is refused.
    let checked: Promise<void> | undefined;
    const fence = p.f.fakes["session.fenceAttempt.v1"];
    if (!fence) expect.unreachable();
    p.f.fakes["session.fenceAttempt.v1"] = async (request) => {
      if (request.variant === "stop" && turns === 2) {
        checked ??= repeat();
        await checked.catch(() => {});
      }
      return fence(request);
    };
    await lab.run(p.f);
    if (!checked) expect.unreachable();
    await checked;
  });

  // Why: a cancel that arrives while a stop is under way must win, or the run stays stopped for ever.
  it("a cancel during stopping is kept, and an unexplained one is refused before it is recorded", async () => {
    const cancel = crypto.randomUUID();
    const stop = crypto.randomUUID();
    const stopping = Promise.withResolvers<void>();
    const p: Project = await project({
      interruption: async ({ commandKey }) =>
        commandKey === stop
          ? { type: "stop_authorized" }
          : commandKey === cancel
            ? { type: "run_cancelled" }
            : undefined,
    });
    const { projectId, runId } = p.f.start;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "stop", commandKey: stop });
      await stopping.promise;
      return p.host.seal(execution, { wipCommit: head }).result;
    };
    const record = p.f.fakes["session.recordTransition.v1"];
    if (!record) expect.unreachable();
    p.f.fakes["session.recordTransition.v1"] = async (request) => {
      const receipt = await record(request);
      if (request.toState === "stopping" && request.fromState === "in_turn") {
        stopping.resolve();
        const beforeAll = await db.readRunState(p.context, runId);
        const same = { ...request, fromState: "stopping", effectSeq: 1000, commandKey: crypto.randomUUID() } as const;
        await expect(p.control["session.recordTransition.v1"](same)).rejects.toMatchObject(refused("invalid_request"));
        expect(await db.readRunState(p.context, runId)).toStrictEqual(beforeAll);
        await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "cancel", commandKey: cancel });
      }
      return receipt;
    };
    if ((await lab.run(p.f)).result.variant !== "cancelled") expect.unreachable();
    expect((await events(p)).slice(-3)).toStrictEqual(["stop_authorized", "run_cancelled", "interrupt_confirmed"]);
  });

  // Why: a clean end has to take the gateway away from the sandbox, too.
  it("the token of an ended run opens nothing, and no new one can be bound", async () => {
    const p = await project();
    const seen: unknown[] = [];
    const run = p.f.fakes["session.runTurn.v1"];
    if (!run) expect.unreachable();
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      const [token] = answer(p, "session.bindRunToken.v1");
      if (!token) expect.unreachable();
      seen.push(await db.checkRunTokenBinding(p.context, token));
      return run(execution);
    };
    await lab.run(p.f);
    const [token] = answer(p, "session.bindRunToken.v1");
    if (!token) expect.unreachable();
    seen.push(await db.checkRunTokenBinding(p.context, token));
    expect(seen).toStrictEqual(["bound", "attempt_superseded"]);
    expect(await p.store.lookupRunToken(token.tokenHash)).toBe(undefined);
    const next = { ...token, tokenHash: `sha256:${"9".repeat(64)}` as const };
    await expect(p.control["session.bindRunToken.v1"](next)).rejects.toMatchObject(refused("attempt_superseded"));
  });

  // Why: a crash can hit the attempt that took a finished turn over. The journal is still the first one's.
  it("a finished turn outlives a second crash, and only its own attempt and seal count", async () => {
    const p = await project();
    const { control, context } = p;
    const { projectId, runId, assignmentId } = p.f.start;
    const { fence, assemble, sealed } = steps(p);
    const [a, stale] = [await fence(), refused("attempt_superseded")];
    await assemble(a);
    const request = await sealed(a);
    const { logicalTurn, batchId, journalRef, journalDigest } = request;
    const original = p.host.journals.get(journalRef) ?? expect.unreachable();
    const { execution } = JSON.parse(original);

    const b = await fence();
    const read = { projectId, runId, logicalTurn, originalAttemptId: a.attemptId, fence: b };
    const given = { batchId, turnContentDigest: execution.turnContentDigest };
    const superseded = { code: "attempt_superseded" };
    expect(await db.readTurnOrigin(context, read)).toStrictEqual(given);
    await expect(db.readTurnOrigin(context, { ...read, fence: a })).rejects.toMatchObject(superseded);
    await expect(db.readTurnOrigin(context, { ...read, originalAttemptId: b.attemptId })).rejects.toMatchObject(
      superseded,
    );

    const take = { projectId, assignmentId };
    const adoption = { variant: "adopt_completed_journal", turn: logicalTurn, priorFence: a, journalDigest } as const;
    const native = { variant: "adopt_native_resume", turn: logicalTurn, priorFence: a } as const;
    const reserve = control["session.reserveTurn.v1"];
    await expect(reserve({ ...take, requestId: crypto.randomUUID(), fence: b, adoption: native })).rejects.toThrow(
      /only from its completed journal/,
    );
    expect(await reserve({ ...take, requestId: crypto.randomUUID(), fence: b, adoption })).toStrictEqual(logicalTurn);
    const c = await fence();
    // The second attempt only took the turn over. "Missing" would make the finished turn run again.
    await expect(
      db.readTurnOrigin(context, { ...read, fence: c, originalAttemptId: b.attemptId }),
    ).rejects.toMatchObject(superseded);
    expect(await db.readTurnOrigin(context, { ...read, fence: c })).toStrictEqual(given);
    const again = { ...adoption, priorFence: b };
    expect(await reserve({ ...take, requestId: crypto.randomUUID(), fence: c, adoption: again })).toStrictEqual(
      logicalTurn,
    );

    // Another completion under the same journal name is not the one that was taken over.
    const prepare = control["session.prepareCommit.v1"];
    const other = p.host.seal(execution, { wipCommit: "c".repeat(40) }).record;
    await expect(prepare({ ...request, fence: c, journalDigest: other.digest })).rejects.toMatchObject(stale);
    expect(await p.memory.summaryRows()).toStrictEqual([]);

    p.host.journals.set(journalRef, original);
    p.host.summaries.set(journalRef, {
      ...(p.host.summaries.get(journalRef) ?? expect.unreachable()),
      headRevision: head,
    });
    const command = await prepare({ ...request, fence: c });
    await control["session.commitTurn.v1"](command);
    expect((await turnsOf(p)).map((row) => [row.seq, row.generation, row.checkpoint_id])).toStrictEqual([
      [1, 3, command.checkpointId],
    ]);
  });

  // Why: "never presented" lets a run start the turn again, so only a turn without a batch may give it.
  it("only a turn that was never given to its attempt has no origin", async () => {
    const p = await project();
    const { projectId, runId, assignmentId } = p.f.start;
    const { fence, assemble } = steps(p);
    const a = await fence();
    await assemble(a);
    const requestId = crypto.randomUUID();
    const logicalTurn = await p.control["session.reserveTurn.v1"]({ requestId, projectId, assignmentId, fence: a });
    const read = { projectId, runId, logicalTurn, originalAttemptId: a.attemptId, fence: await fence() };
    expect(await db.readTurnOrigin(p.context, read)).toBe(undefined);
  });

  // Why: a run that ends with a result nobody stored would ship nothing, or something else.
  it("a run completes only with the result of its own committed turn", async () => {
    const p = await project();
    let checked = 0;
    const record = p.f.fakes["session.recordTransition.v1"];
    if (!record) expect.unreachable();
    p.f.fakes["session.recordTransition.v1"] = async (request) => {
      if (request.toState === "completed")
        for (const causeRef of ["invented", String((await turnsOf(p))[0]?.checkpoint_id)]) {
          const invented = { ...request, causeRef, effectSeq: 1000 };
          await expect(p.control["session.recordTransition.v1"](invented)).rejects.toMatchObject(
            refused("invalid_request"),
          );
          checked++;
        }
      return record(request);
    };
    if ((await lab.run(p.f)).result.variant !== "completed") expect.unreachable();
    if (checked !== 2) expect.unreachable();
  });

  // Why: a commit under a lost seal, for another batch or with an open question would be believed for ever.
  it("a journal that isn't the sealed one, or that asks something, is refused before anything is written", async () => {
    for (const asks of ["waiting_for", "approval_requested", "message"] as const) {
      const asking = await project();
      const { fence, assemble, sealed } = steps(asking);
      const current = await fence();
      await assemble(current);
      const request = await sealed(current, asks === "message" ? { publicationSlot: 0 } : { turnOutcome: asks });
      await expect(asking.control["session.prepareCommit.v1"](request)).rejects.toMatchObject(
        refused("invalid_request"),
      );
    }
    const p = await project();
    const { fence, assemble, sealed } = steps(p);
    const current = await fence();
    await assemble(current);
    const request = await sealed(current);
    const prepare = p.control["session.prepareCommit.v1"];
    const { journalRef } = request;
    const raw = p.host.journals.get(journalRef);
    const summary = p.host.summaries.get(journalRef);
    if (!(raw && summary)) expect.unreachable();
    const changed = raw.replace('"stopReason":"end"', '"stopReason":"max_steps"');
    const other = refused("IDEMPOTENCY_CONFLICT");
    await expect(prepare({ ...request, batchId: "other" })).rejects.toMatchObject(other);
    await expect(prepare({ ...request, journalDigest: `sha256:${"0".repeat(64)}` })).rejects.toMatchObject(other);
    p.host.journals.set(journalRef, changed);
    await expect(prepare(request)).rejects.toMatchObject(other);
    // A journal of this turn, properly sealed, but for a batch that was never bound.
    const { execution } = JSON.parse(raw);
    const unbound = p.host.seal({ ...execution, batchId: "other" }, { wipCommit: head }).record;
    await expect(prepare({ ...request, batchId: "other", journalDigest: unbound.digest })).rejects.toMatchObject(other);
    p.host.journals.set(journalRef, raw);
    p.host.summaries.set(journalRef, { ...summary, commitCount: 2 });
    const command = await prepare(request);
    const commit = p.control["session.commitTurn.v1"];
    await expect(commit(command)).rejects.toMatchObject(other);
    p.host.summaries.set(journalRef, summary);
    await expect(commit({ ...command, checkpointId: "other" })).rejects.toMatchObject(other);
    p.host.journals.set(journalRef, changed);
    await expect(commit(command)).rejects.toMatchObject(other);
    // A valid journal of the same attempt and batch, but not the completion that was prepared.
    p.host.seal(execution, { turnOutcome: "continue", wipCommit: head });
    await expect(commit(command)).rejects.toMatchObject(other);
    const [row] = await turnsOf(p);
    expect([row?.reserved, row?.checkpoint_id]).toStrictEqual([true, null]);
    expect(await p.memory.summaryRows()).toStrictEqual([]);
  });

  // Why: two workers can hold the same commit after a timeout, and a new attempt can start in between.
  it("of two commits one is stored, and a new attempt lets a whole one through or none", async () => {
    let onRead = () => {};
    const p: Project = await project({
      files: {
        readJournal: async (id) => {
          onRead();
          return p.host.journals.get(id);
        },
        readSummary: async (id) => p.host.summaries.get(id),
        readResult: async () => undefined,
        readAnswer: async () => undefined,
      },
    });
    const { control } = p;
    const { fence, assemble, sealed } = steps(p);
    let current = await fence();
    await assemble(current);
    const kept = { committed: 0, superseded: 0 };
    for (let i = 0; i < races; i++) {
      const same = await control["session.prepareCommit.v1"](await sealed(current));
      const both = await Promise.all([control["session.commitTurn.v1"](same), control["session.commitTurn.v1"](same)]);
      expect(both[0]).toStrictEqual(both[1]);

      const request = await sealed(current);
      const command = await control["session.prepareCommit.v1"](request);
      // The first two rounds fix the order, so both ends are always proved. In the others the new attempt starts when
      // the commit reads its journal, just before the transaction.
      const read = Promise.withResolvers<void>();
      onRead = read.resolve;
      const early = i === 0 ? await fence() : undefined;
      const committing = control["session.commitTurn.v1"](command);
      const replaced = early ?? (i === 1 ? committing : read.promise).then(fence);
      const [commit, next] = await Promise.allSettled([committing, replaced]);
      onRead = () => {};
      if (!(next.status === "fulfilled")) expect.unreachable();
      const { logicalTurn, fence: priorFence, journalDigest } = request;
      if (commit.status === "rejected") {
        expect(commit.reason).toBeInstanceOf(ApplicationFailure);
        expect(commit.reason).toMatchObject(refused("attempt_superseded"));
        kept.superseded++;
        const { projectId, assignmentId } = logicalTurn;
        const adoption = { variant: "adopt_completed_journal", turn: logicalTurn, priorFence, journalDigest } as const;
        const take = { requestId: crypto.randomUUID(), projectId, assignmentId, fence: next.value, adoption };
        const wrong = {
          ...take,
          adoption: { ...adoption, journalDigest: `sha256:${"0".repeat(64)}` as const },
        };
        await expect(control["session.reserveTurn.v1"](wrong)).rejects.toMatchObject(refused("invalid_request"));
        expect(await control["session.reserveTurn.v1"](take)).toStrictEqual(logicalTurn);
        const again = await control["session.prepareCommit.v1"]({ ...request, fence: next.value });
        expect(again.checkpointId).toBe(command.checkpointId);
        await control["session.commitTurn.v1"](again);
      } else kept.committed++;
      const { checkpointId } = command;
      if ((await control["session.readTurn.v1"]({ logicalTurn, checkpointId })).turnOutcome !== "result")
        expect.unreachable();
      current = next.value;
      await assemble(current);
    }
    const stored = await turnsOf(p);
    expect(new Set(stored.map((row) => row.checkpoint_id)).size).toBe(races * 2);
    expect(stored.length).toBe(races * 2);
    if (!(kept.committed && kept.superseded)) expect.unreachable();
    console.info(`committed ${kept.committed}, taken over ${kept.superseded}`);
  });
});

describe("a reservation held by an earlier run", () => {
  async function competingRuns(closed: boolean) {
    const p = await project();
    const host = { epoch: "runner", agents: [], containers: [] };
    const inspected: string[] = [];
    let seen: ReadonlySet<string> = new Set();
    async function compare() {
      const records = (await db.readAgentRecords(p.context, [])).map((record) => {
        if (record.runId === fence.runId) inspected.push(record.runId);
        return {
          ...record,
          workflow: closed && record.runId === fence.runId ? ("closed" as const) : ("open" as const),
        };
      });
      const next = compareAgents(records, host, seen);
      seen = next.seen;
      for (const action of next.corrections) {
        if (action.kind !== "release" || !validateRunId(action.run.runId)) expect.unreachable();
        expect(await db.releaseLostAgent(p.context, { ...action.run, runId: action.run.runId })).toBe(true);
      }
    }
    const earlier = steps(p);
    const priorFence = await earlier.fence();
    await earlier.assemble(priorFence);
    const { logicalTurn: turn, journalDigest } = await earlier.sealed(priorFence);
    const fence = await earlier.fence();
    const { projectId, assignmentId } = p.f.start;
    const reserve = p.control["session.reserveTurn.v1"];
    const held = await reserve({
      projectId,
      assignmentId,
      fence,
      requestId: "earlier",
      adoption: { variant: "adopt_completed_journal", turn, priorFence, journalDigest },
    });
    const { runId } = fixture().start;
    const next = steps(p, { assignmentId, runId });
    const nextFence = await next.fence();
    await next.assemble(nextFence);
    return {
      p,
      fence,
      held,
      inspected,
      compare,
      reserveNext: () => reserve({ projectId, assignmentId, fence: nextFence, requestId: "next" }),
    };
  }

  it("releases a stranded run with a sealed turn and gives its assignment the next turn", async () => {
    const { p, fence, held, inspected, compare, reserveNext } = await competingRuns(true);
    expect((await db.readRunState(p.context, fence.runId))?.ended).toBe(false);
    await compare();
    await expect(reserveNext()).rejects.toThrow(/turn_already_reserved/);
    await compare();
    expect(inspected).toStrictEqual([fence.runId, fence.runId]);
    expect(await db.readRunState(p.context, fence.runId)).toMatchObject({
      ended: true,
      active: false,
      state: { tag: "failed", reason: "recovery_exhausted" },
      turn: null,
    });
    const next = await reserveNext();
    expect(next.logicalTurnSeq - held.logicalTurnSeq).toBe(1);
    expect(await reserveNext()).toStrictEqual(next);
  });

  it("keeps the turn when its holder is still at work", async () => {
    const { p, fence, held, inspected, compare, reserveNext } = await competingRuns(false);
    await compare();
    await compare();
    await expect(reserveNext()).rejects.toThrow(/turn_already_reserved/);
    expect(inspected).toStrictEqual([fence.runId, fence.runId]);
    expect(await db.readRunState(p.context, fence.runId)).toMatchObject({
      ended: false,
      active: true,
      turn: { fence, logicalTurn: held },
    });
  });
});
