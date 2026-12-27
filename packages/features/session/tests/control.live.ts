// The control activities on a real PostgreSQL, run by packages/platform-db/tests/postgres.sh beside the races.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { type Fence, type ReviewAnswer, type TurnCommit, validateRunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { AllActivities } from "@acharapakha/factory-contracts/temporal";
import * as db from "@acharapakha/factory-platform-db";
import { resolveTestSettings } from "@acharapakha/factory-testkit";
import { ApplicationFailure } from "@temporalio/activity";
import { head, lost, openDatabase, type Project, project, steps, untrusted } from "./control-lab.ts";
import { at, fixture, Lab } from "./harness.ts";

const races = Number(process.env.CONTROL_RACES ?? 50);
const lab = new Lab();
let database: Awaited<ReturnType<typeof openDatabase>>;
before(async () => {
  database = await openDatabase();
  await lab.open();
});
after(async () => {
  await lab.env?.teardown();
  await database?.close();
});

const refused = (type: string) => (error: unknown) =>
  (error instanceof ApplicationFailure && error.type === type && error.nonRetryable === true) ||
  assert.fail(`${error}`);
const turnsOf = ({ rows }: Project) =>
  rows(
    "select logical_turn_seq::int as seq, generation::int, reserved, checkpoint_id, abandon_reason from public.turns order by 1",
  );
function answer<N extends keyof AllActivities>({ answers }: Project, name: N) {
  const inputs = answers.filter((a) => a.name === name);
  assert.ok(inputs.length, `${name} was not called`);
  return inputs.map((a) => a.input as Parameters<AllActivities[N]>[0]);
}
/** Walks the causes: the run ended because a call failed for good with this type. */
const endedBy = (type: string) => (error: unknown) => {
  for (let e = error; e instanceof Error; e = e.cause)
    if (e instanceof ApplicationFailure && e.type === type) return true;
  return assert.fail(`${error}`);
};
async function events({ context, f }: Project) {
  const page = await db.readLedger(context, 0, 100);
  return page.flatMap(({ aggregate, body }) =>
    aggregate.id === f.start.runId && "statement" in body ? [JSON.parse(body.statement).type] : [],
  );
}

// Why: this is the only path that turns the agent's commit into a stored result, and every answer may be lost once.
test("a run fences, reserves, takes a turn, commits it once and ends", async () => {
  const p = await project(database);
  const { result } = await lab.run(p.f);
  assert.ok(result.variant === "completed");
  assert.equal(p.f.executions.length, 1);
  const [row, ...others] = await turnsOf(p);
  assert.deepEqual([row?.seq, row?.reserved, others.length], [1, false, 0]);
  assert.deepEqual(await events(p), [
    "slots_granted",
    "sandbox_ready",
    "admit_requested",
    "turn_reserved",
    "turn_committed",
    "task_result_submitted",
  ]);
  const summary = await db.readChangeSummary(p.context, p.f.start.itemId, head);
  assert.equal(summary?.headRevision, head);
  // The ticket was untrusted, so the result is too.
  const [stored] = await p.rows("select checkpoint->'disposition'->'labels' as labels from public.turns");
  assert.deepEqual(stored?.labels, untrusted);
});

// The control lab redelivers every request. Its provider has no price, so only a token limit lets it start.
for (const mode of ["tokens", "missing", "money", "outage"] as const)
  test(`a stored limit checks each turn once (${mode})`, async () => {
    const p = await project(database);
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
      await assert.rejects(lab.run(earlier), endedBy("spend_unknown"));
      assert.equal(executions.length, 0);
      assert.deepEqual(await p.rows("select decision from public.turn_meter"), []);
      assert.deepEqual((await db.readTogether(p.context, (read) => read.projectSpendRows())).attempts, []);
      assert.equal((await lab.run(p.f)).result.variant, "completed");
      assert.equal(executions.length, 1);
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
    await assert.rejects(lab.run(p.f), endedBy(refusal));
    assert.equal(executions.length, mode === "money" ? 0 : 1);
    const decisions = await p.rows("select decision from public.turn_meter order by logical_turn_seq");
    assert.deepEqual(
      decisions.map((row) => row.decision),
      mode === "money" ? [refusal] : ["allow", refusal],
    );
    assert.ok((await turnsOf(p)).every((row) => !row.reserved));
  });

// Why: running a finished turn again costs money and can change the result.
test("a journal sealed before the crash is committed by the next attempt and not run again", async () => {
  const p = await project(database);
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    p.f.executions.push(execution);
    await p.readTicket();
    p.host.seal(execution, { wipCommit: head });
    return lost();
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "completed");
  assert.equal(p.f.executions.length, 1);
  const [row, ...others] = await turnsOf(p);
  assert.deepEqual([row?.seq, row?.generation, row?.reserved, others.length], [1, 2, false, 0]);
  assert.ok(await db.readChangeSummary(p.context, p.f.start.itemId, head));
});

// Why: the lost attempt may have changed files, so nobody may take the second try for the first one.
test("a turn lost without a finished journal is given up with its reason and starts again marked", async () => {
  const p = await project(database);
  const run = p.f.fakes["session.runTurn.v1"];
  assert.ok(run);
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    if (p.f.executions.length) return run(execution);
    p.f.executions.push(execution);
    return lost();
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    p.f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.fence.generation, e.possiblySeen]),
    [
      [1, 1, false],
      [2, 2, true],
    ],
  );
  assert.deepEqual(
    (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    [
      [1, false, "fresh_rehydration", false],
      [2, false, null, true],
    ],
  );
  assert.deepEqual((await events(p)).slice(3, 7), ["turn_reserved", "turn_lost", "attempt_started", "turn_committed"]);
});

// Why: a finished turn needs no recovery, so a spent limit must not throw it away. Unfinished work ends the run.
test("at the recovery limit a sealed turn is still committed, and an unfinished one ends the run", async () => {
  for (const finished of [true, false]) {
    const p = await project(database);
    p.f.snapshot.values["run.max_recoveries"] = 0;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      if (finished) p.host.seal(execution, { wipCommit: head });
      return lost();
    };
    if (finished) assert.equal((await lab.run(p.f)).result.variant, "completed");
    else {
      // The lost turn left no journal, so the run can't show what the agent saw in it.
      await assert.rejects(lab.run(p.f), endedBy("run_end_unproven"));
      assert.equal((await events(p)).at(-1), "recovery_exhausted");
    }
    assert.equal(p.f.executions.length, 1);
    const [row] = await turnsOf(p);
    assert.deepEqual([row?.reserved, row?.checkpoint_id !== null], [false, finished]);
  }
});

// Why: what storage keeps of such a run must be ended too, with its token and its turn.
test("a run that showed a protected value is stored as failed and leaves no reservation or live fence", async () => {
  const p = await project(database);
  const tokenState = () =>
    db.checkRunTokenBinding(p.context, answer(p, "session.bindRunToken.v1")[0] ?? assert.fail("no token was bound"));
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    p.f.executions.push(execution);
    assert.equal(await tokenState(), "bound");
    throw ApplicationFailure.nonRetryable("lost", "turn_lost", {
      ...{ kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown" },
      reason: "protected_value_shown",
    });
  };
  await assert.rejects(lab.run(p.f), endedBy("protected_value_shown"));
  assert.equal(p.f.executions.length, 1);
  assert.equal((await events(p)).at(-1), "recovery_exhausted");
  const [row] = await turnsOf(p);
  assert.deepEqual([row?.reserved, row?.checkpoint_id], [false, null]);
  // The fence is no longer live, and the gateway refuses the token for that.
  assert.equal(await tokenState(), "attempt_superseded");
});

// Why: a worker that was only slow must not write into the run that replaced it.
test("an attempt that comes late is refused everywhere and changes nothing", async () => {
  const p = await project(database);
  const run = p.f.fakes["session.runTurn.v1"];
  assert.ok(run);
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
    assert.ok(reservation && token && fencing && transition && first && prepared);
    const { logicalTurn, batchId } = first;
    const { result } = p.host.seal(first, { wipCommit: "c".repeat(40) });
    assert.ok(result.variant === "completed");
    const { journalRef, journalDigest } = result;
    const facts = async () => [
      await turnsOf(p),
      await p.rows("select head_revision from public.change_summaries"),
      await db.readRunState(p.context, p.f.start.runId),
      await events(p),
    ];
    const before = await facts();
    await assert.rejects(control["session.reserveTurn.v1"](reservation), stale);
    await assert.rejects(control["session.bindRunToken.v1"](token), stale);
    for (const fence of [old, current])
      await assert.rejects(
        control["session.prepareCommit.v1"]({ logicalTurn, fence, batchId, journalRef, journalDigest }),
        stale,
      );
    const abandon = { logicalTurn, fence: old, event: "nothing_presented" } as const;
    await assert.rejects(control["session.abandonTurn.v1"](abandon), refused("IDEMPOTENCY_CONFLICT"));
    await assert.rejects(control["session.commitTurn.v1"](prepared), refused("IDEMPOTENCY_CONFLICT"));
    restore();
    await assert.rejects(control["session.commitTurn.v1"](prepared), stale);
    // These requests name no attempt. A repeat gets the first answer, and a new one must fit the stored state.
    assert.deepEqual(await control["session.fenceAttempt.v1"](fencing), old);
    await assert.rejects(
      control["session.recordTransition.v1"]({ ...transition, effectSeq: 1000 }),
      refused("stale_revision"),
    );
    const { checkpointId } = prepared;
    await assert.rejects(control["session.readTurn.v1"]({ logicalTurn, checkpointId }), refused("invalid_request"));
    assert.deepEqual(await facts(), before);
  };
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    const { logicalTurn, fence, batchId } = execution;
    if (p.f.executions.length === 0) {
      p.f.executions.push(execution);
      // It finished and prepared, but nobody can read its journal while it is replaced.
      const { result } = p.host.seal(execution, { wipCommit: head });
      assert.ok(result.variant === "completed");
      const { journalRef, journalDigest } = result;
      prepared = await p.control["session.prepareCommit.v1"]({
        logicalTurn,
        fence,
        batchId,
        journalRef,
        journalDigest,
      });
      // Work that is given up must not count as the run's change.
      assert.deepEqual(await p.rows("select from public.change_summaries"), []);
      const journal = p.host.journals.get(journalRef) ?? assert.fail();
      const summary = p.host.summaries.get(journalRef) ?? assert.fail();
      restore = () => {
        p.host.journals.set(journalRef, journal);
        p.host.summaries.set(journalRef, summary);
      };
      p.host.journals.delete(journalRef);
      return lost();
    }
    const done = await run(execution);
    const [first] = p.f.executions;
    assert.ok(first);
    await late(first.fence, fence);
    return done;
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    (await turnsOf(p)).map((row) => row.checkpoint_id !== null),
    [false, true],
  );
});

// Why: the request doesn't say which command came, and a guess would record a stop as a cancel.
test("a cancel during a turn is recorded as what the stored command says", async () => {
  const commandKey = crypto.randomUUID();
  const cancelled = Promise.withResolvers<void>();
  const p = await project(database, {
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
    const { causation: _, ...started } = answer(p, "session.recordTransition.v1").at(-1) ?? assert.fail();
    const unknown = { ...started, fromState: "in_turn", toState: "stopping", effectSeq: 1000 } as const;
    await assert.rejects(
      p.control["session.recordTransition.v1"]({ ...unknown, commandKey: crypto.randomUUID() }),
      refused("invalid_request"),
    );
    await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "cancel", commandKey });
    // Like a real host, it ends only once the workflow has asked it to, and its journal says how.
    await cancelled.promise;
    return p.host.seal(execution, { wipCommit: head }).result;
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "cancelled");
  assert.deepEqual((await events(p)).slice(-2), ["run_cancelled", "interrupt_confirmed"]);
  const [row] = await p.rows("select reserved, abandon_reason from public.turns");
  assert.deepEqual(row, { reserved: false, abandon_reason: "stop_or_cancel" });
});

// Why: the turn is finished and paid for, so a command that arrives before its commit must not make it run again.
for (const command of ["stop", "revoke"] as const)
  for (const adopted of [false, true])
    test(`a ${command} before the commit of a ${adopted ? "taken over" : "finished"} turn comes after it`, async () => {
      const resumed = crypto.randomUUID();
      const p = await project(database, {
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
      assert.ok(run && record);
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
      assert.equal(result.variant, "completed");
      assert.equal(p.f.executions.length, 1);
      const [row, ...others] = await turnsOf(p);
      assert.deepEqual([row?.seq, row?.reserved, others.length], [1, false, 0]);
      assert.ok(row?.checkpoint_id);
      const told = command === "stop" ? "stop_authorized" : "run_fenced";
      assert.deepEqual((await events(p)).slice(-4), [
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
test("a stop during a turn reads the turn's journal while control still answers for it, and once more at the end", async () => {
  const stop = crypto.randomUUID();
  const p = await project(database, {
    interruption: async ({ commandKey }) => ({ type: commandKey === stop ? "stop_authorized" : "resume_explicit" }),
  });
  const { projectId } = p.f.start;
  const send = (kind: "stop" | "resume", commandKey: string) =>
    lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind, commandKey });
  const read = p.f.fakes["session.readJournal.v1"];
  assert.ok(read);
  const answers: string[] = [];
  const ended = Promise.withResolvers<void>();
  p.f.fakes["session.readJournal.v1"] = async (request) => {
    const journal = await read(request).finally(() => ended.resolve());
    answers.push(journal.variant);
    const [stopped] = p.f.executions;
    if (answers.length === 1 || !stopped) return journal;
    const { logicalTurn, fence, batchId } = stopped;
    assert.deepEqual([request.logicalTurn, request.originalAttemptId], [logicalTurn, fence.attemptId]);
    const { projectId, runId } = request;
    const turn = { projectId, runId, logicalTurn, fence, batchId, journalId: "journal", digest: digest("journal") };
    const loss = { kind: "runtime_error", errorClass: "fatal", submissionPhase: "unknown", reason: "stopped" } as const;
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
  assert.equal((await lab.run(p.f)).result.variant, "completed");
  assert.deepEqual(answers, ["missing", "missing"]);
  assert.equal(p.f.executions.length, 2);
});

// Why: storage can be fenced before the workflow hears of it. The result can't be stored then, and a resume would
// do the work again.
test("a run whose finished turn can't be committed any more ends and says why", async () => {
  const p = await project(database, { interruption: async () => ({ type: "run_fenced", reason: "revoked" }) });
  const { projectId, runId } = p.f.start;
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    p.f.executions.push(execution);
    p.host.seal(execution, { wipCommit: head });
    return lost();
  };
  const reserve = p.f.fakes["session.reserveTurn.v1"];
  assert.ok(reserve);
  p.f.fakes["session.reserveTurn.v1"] = async (request) => {
    const turn = await reserve(request);
    if (request.adoption) {
      const fenced = { variant: "fence", fenceReason: "revoked", projectId, runId } as const;
      await p.control["session.fenceAttempt.v1"]({ ...fenced, requestId: crypto.randomUUID() });
      await lab.handle(p.f).signal("session.runFenced.v1", { projectId, reason: "revoked", causeRef: "revocation" });
    }
    return turn;
  };
  await assert.rejects(lab.run(p.f), endedBy("attempt_superseded"));
  assert.equal(p.f.executions.length, 1);
  const rows = await turnsOf(p);
  assert.deepEqual(
    rows.map((row) => [row.reserved, row.abandon_reason, row.checkpoint_id]),
    [[false, "stop_or_cancel", null]],
  );
});

// Why: what a reviewer said has to be about the change it was started for, and must be there as soon as its run is over.
test("a review's answer is stored with its turn, and one about another change ends the run", async () => {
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
    const p = await project(database);
    const { itemId, runId } = p.f.start;
    const stored = () => db.readTogether(p.context, (read) => read.review(itemId));
    assert.equal(await stored(), null);
    p.launch.review = review;
    p.f.fakes["session.runTurn.v1"] = async (execution) => {
      p.f.executions.push(execution);
      assert.deepEqual((await stored())?.answer, null);
      return p.host.seal(execution, {}, given).result;
    };
    const wrong = given !== undefined && given !== answer;
    if (wrong) await assert.rejects(lab.run(p.f), endedBy("invalid_request"));
    else assert.equal((await lab.run(p.f)).result.variant, "completed");
    const { phase, traversalId, ...rest } = (await stored()) ?? assert.fail();
    assert.equal(traversalId, p.f.start.traversalId);
    assert.deepEqual(rest, { runId, headRevision: answer.headRevision, answer: given === answer ? answer : null });
    // A run that ends with an error keeps its phase.
    assert.equal(phase, wrong ? "in_turn" : "completed");
  }
});

// Why: a disk may be slow or restart, but a file that never comes must not hold the run and its slot for ever.
for (const file of ["journal", "summary"] as const)
  test(`a ${file} that comes late is committed, and one that never comes ends the run`, async () => {
    for (const missing of [3, Number.POSITIVE_INFINITY]) {
      let reads = 0;
      const late = <T>(kind: typeof file, value: T) => (kind === file && ++reads <= missing ? undefined : value);
      const p: Project = await project(database, {
        files: {
          readJournal: async (id) => late("journal", p.host.journals.get(id)),
          readSummary: async (id) => late("summary", p.host.summaries.get(id)),
          readResult: async () => undefined,
          readAnswer: async () => undefined,
        },
      });
      if (missing === 3) assert.equal((await lab.run(p.f)).result.variant, "completed");
      else await assert.rejects(lab.run(p.f), endedBy(`${file}_not_found`));
      assert.ok(reads > 3 && reads < 30);
      assert.equal(p.f.executions.length, 1);
      const [row] = await turnsOf(p);
      assert.equal(row?.checkpoint_id !== null, missing === 3);
      if (missing !== 3) assert.ok(p.f.releases.length);
      // The error ends the run, but only its fence can take the gateway away from the sandbox.
      const [live] = await p.rows(
        "select count(*)::int as n from public.run_tokens where run_id=$1 and revoked_at is null",
        p.f.start.runId,
      );
      assert.equal(live?.n, 0);
    }
  });

// Why: an outage of the store says nothing about the file, and one miss before a long break is no search.
test("only repeated misses count as a missing file, not read errors or a break", async () => {
  let reads = 0;
  const p: Project = await project(database, {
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
  assert.equal((await lab.run(p.f)).result.variant, "completed");
  assert.ok(reads > 18);
  assert.equal(p.f.executions.length, 1);
});

// Both runs use the same assignment. Storage must revoke the first token and issue a new turn number.
test("a switch closes the first writer before the next provider commits", async () => {
  const p = await project(database);
  const { f } = p;
  const { provider, profileId, ...base } = f.start;
  const start = { ...base, role: "lead" };
  const chain = [profileId, "other"];
  f.snapshot.values["project.bindings.{role}"].lead = { chain };
  const execute = f.fakes["session.runTurn.v1"];
  assert.ok(execute);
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
  assert.deepEqual(first.result, { variant: "superseded", runId: start.runId, cause: "failover_decided" });
  const [token] = answer(p, "session.bindRunToken.v1");
  assert.ok(token);
  assert.equal(await db.checkRunTokenBinding(p.context, token), "attempt_superseded");
  f.fakes["session.runTurn.v1"] = execute;
  f.fakes["scheduling.chooseProfile.v1"] = async () => ({
    variant: "selected",
    profileId: "other",
    provider: "codex",
    providerAccountRef: "account",
    skipped: [],
  });
  const balance = f.fakes["usage.quotaState.v1"];
  assert.ok(balance);
  f.fakes["usage.quotaState.v1"] = async (account) => ({ ...(await balance(account)), ...account });
  const runId: string = crypto.randomUUID();
  assert.ok(validateRunId(runId));
  const replacement = await lab.run({
    start: { ...start, runId, predecessor: { runId: start.runId, reason: "failover" } },
    fakes: f.fakes,
  });
  assert.equal(replacement.result.variant, "completed");
  assert.equal(f.executions[0]?.possiblySeen, true);
  assert.deepEqual(
    (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    [
      [1, false, "failover_fresh_session", false],
      [2, false, null, true],
    ],
  );
});

// Why: a plan limit is an ordinary pause. Its turn may have changed files, so the next one has to know.
test("after a plan limit the run waits for the reset, starts a new turn and commits it", async () => {
  const p = await project(database);
  const run = p.f.fakes["session.runTurn.v1"];
  assert.ok(run);
  const time = () => lab.env.currentTimeMs();
  const resets = (await time()) + 3 * 60 * 60_000;
  p.f.fakes["usage.observe.v1"] = async () => ({ variant: "accepted", revision: 1 });
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    if (p.f.executions.length) {
      assert.ok((await time()) >= resets);
      return run(execution);
    }
    p.f.executions.push(execution);
    const { logicalTurn, fence } = execution;
    return { variant: "limit_hit", kind: "rate", logicalTurn, fence, resetsAt: new Date(resets).toISOString() };
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "completed");
  assert.deepEqual(
    p.f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.possiblySeen]),
    [
      [1, false],
      [2, true],
    ],
  );
  assert.deepEqual(
    (await turnsOf(p)).map((row) => [row.seq, row.reserved, row.abandon_reason, row.checkpoint_id !== null]),
    [
      [1, false, "fresh_rehydration", false],
      [2, false, null, true],
    ],
  );
  assert.deepEqual((await events(p)).slice(3), [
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
test("every repeated call gets its first answer after the run has moved on and its files are gone", async () => {
  let known = true;
  const stop = crypto.randomUUID();
  const p = await project(database, {
    interruption: async ({ commandKey }) => {
      if (!known) return undefined;
      return commandKey === stop ? { type: "stop_authorized" } : { type: "resume_explicit" };
    },
  });
  const { projectId } = p.f.start;
  const record = p.f.fakes["session.recordTransition.v1"];
  assert.ok(record);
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
    assert.equal(p.f.executions.length, 2);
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
      assert.deepEqual(await run(input), output, name);
      if ("adoption" in input) adoptions++;
      if ("commandKey" in input) commands++;
    }
    assert.deepEqual([adoptions, commands], [1, 2]);
  };
  // The run is over then, but its last attempt still counts. After its last fence each of these calls is refused.
  let checked: Promise<void> | undefined;
  const fence = p.f.fakes["session.fenceAttempt.v1"];
  assert.ok(fence);
  p.f.fakes["session.fenceAttempt.v1"] = async (request) => {
    if (request.variant === "stop" && turns === 2) {
      checked ??= repeat();
      await checked.catch(() => {});
    }
    return fence(request);
  };
  await lab.run(p.f);
  assert.ok(checked);
  await checked;
});

// Why: a cancel that arrives while a stop is under way must win, or the run stays stopped for ever.
test("a cancel during stopping is kept, and an unexplained one is refused before it is recorded", async () => {
  const cancel = crypto.randomUUID();
  const stop = crypto.randomUUID();
  const stopping = Promise.withResolvers<void>();
  const p: Project = await project(database, {
    interruption: async ({ commandKey }) =>
      commandKey === stop ? { type: "stop_authorized" } : commandKey === cancel ? { type: "run_cancelled" } : undefined,
  });
  const { projectId, runId } = p.f.start;
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "stop", commandKey: stop });
    await stopping.promise;
    return p.host.seal(execution, { wipCommit: head }).result;
  };
  const record = p.f.fakes["session.recordTransition.v1"];
  assert.ok(record);
  p.f.fakes["session.recordTransition.v1"] = async (request) => {
    const receipt = await record(request);
    if (request.toState === "stopping" && request.fromState === "in_turn") {
      stopping.resolve();
      const before = await db.readRunState(p.context, runId);
      const same = { ...request, fromState: "stopping", effectSeq: 1000, commandKey: crypto.randomUUID() } as const;
      await assert.rejects(p.control["session.recordTransition.v1"](same), refused("invalid_request"));
      assert.deepEqual(await db.readRunState(p.context, runId), before);
      await lab.handle(p.f).signal("session.runCommand.v1", { projectId, kind: "cancel", commandKey: cancel });
    }
    return receipt;
  };
  assert.equal((await lab.run(p.f)).result.variant, "cancelled");
  assert.deepEqual((await events(p)).slice(-3), ["stop_authorized", "run_cancelled", "interrupt_confirmed"]);
});

// Why: a clean end has to take the gateway away from the sandbox, too.
test("the token of an ended run opens nothing, and no new one can be bound", async () => {
  const p = await project(database);
  const seen: unknown[] = [];
  const run = p.f.fakes["session.runTurn.v1"];
  assert.ok(run);
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    const [token] = answer(p, "session.bindRunToken.v1");
    assert.ok(token);
    seen.push(await db.checkRunTokenBinding(p.context, token));
    return run(execution);
  };
  await lab.run(p.f);
  const [token] = answer(p, "session.bindRunToken.v1");
  assert.ok(token);
  seen.push(await db.checkRunTokenBinding(p.context, token));
  assert.deepEqual(seen, ["bound", "attempt_superseded"]);
  assert.equal(await database.store.lookupRunToken(token.tokenHash), undefined);
  const next = { ...token, tokenHash: `sha256:${"9".repeat(64)}` as const };
  await assert.rejects(p.control["session.bindRunToken.v1"](next), refused("attempt_superseded"));
});

// Why: a crash can hit the attempt that took a finished turn over. The journal is still the first one's.
test("a finished turn outlives a second crash, and only its own attempt and seal count", async () => {
  const p = await project(database);
  const { control, context } = p;
  const { projectId, runId, assignmentId } = p.f.start;
  const { fence, assemble, sealed } = steps(p);
  const [a, stale] = [await fence(), refused("attempt_superseded")];
  await assemble(a);
  const request = await sealed(a);
  const { logicalTurn, batchId, journalRef, journalDigest } = request;
  const original = p.host.journals.get(journalRef) ?? assert.fail();
  const { execution } = JSON.parse(original);

  const b = await fence();
  const read = { projectId, runId, logicalTurn, originalAttemptId: a.attemptId, fence: b };
  const given = { batchId, turnContentDigest: execution.turnContentDigest };
  const superseded = { code: "attempt_superseded" };
  assert.deepEqual(await db.readTurnOrigin(context, read), given);
  await assert.rejects(db.readTurnOrigin(context, { ...read, fence: a }), superseded);
  await assert.rejects(db.readTurnOrigin(context, { ...read, originalAttemptId: b.attemptId }), superseded);

  const take = { projectId, assignmentId };
  const adoption = { variant: "adopt_completed_journal", turn: logicalTurn, priorFence: a, journalDigest } as const;
  const native = { variant: "adopt_native_resume", turn: logicalTurn, priorFence: a } as const;
  const reserve = control["session.reserveTurn.v1"];
  await assert.rejects(
    reserve({ ...take, requestId: crypto.randomUUID(), fence: b, adoption: native }),
    /only from its completed journal/,
  );
  assert.deepEqual(await reserve({ ...take, requestId: crypto.randomUUID(), fence: b, adoption }), logicalTurn);
  const c = await fence();
  // The second attempt only took the turn over. "Missing" would make the finished turn run again.
  await assert.rejects(db.readTurnOrigin(context, { ...read, fence: c, originalAttemptId: b.attemptId }), superseded);
  assert.deepEqual(await db.readTurnOrigin(context, { ...read, fence: c }), given);
  const again = { ...adoption, priorFence: b };
  assert.deepEqual(await reserve({ ...take, requestId: crypto.randomUUID(), fence: c, adoption: again }), logicalTurn);

  // Another completion under the same journal name is not the one that was taken over.
  const prepare = control["session.prepareCommit.v1"];
  const other = p.host.seal(execution, { wipCommit: "c".repeat(40) }).record;
  await assert.rejects(prepare({ ...request, fence: c, journalDigest: other.digest }), stale);
  assert.deepEqual(await p.rows("select from public.change_summaries"), []);

  p.host.journals.set(journalRef, original);
  p.host.summaries.set(journalRef, { ...(p.host.summaries.get(journalRef) ?? assert.fail()), headRevision: head });
  const command = await prepare({ ...request, fence: c });
  await control["session.commitTurn.v1"](command);
  assert.deepEqual(
    (await turnsOf(p)).map((row) => [row.seq, row.generation, row.checkpoint_id]),
    [[1, 3, command.checkpointId]],
  );
});

// Why: "never presented" lets a run start the turn again, so only a turn without a batch may give it.
test("only a turn that was never given to its attempt has no origin", async () => {
  const p = await project(database);
  const { projectId, runId, assignmentId } = p.f.start;
  const { fence, assemble } = steps(p);
  const a = await fence();
  await assemble(a);
  const requestId = crypto.randomUUID();
  const logicalTurn = await p.control["session.reserveTurn.v1"]({ requestId, projectId, assignmentId, fence: a });
  const read = { projectId, runId, logicalTurn, originalAttemptId: a.attemptId, fence: await fence() };
  assert.equal(await db.readTurnOrigin(p.context, read), undefined);
});

// Why: a run that ends with a result nobody stored would ship nothing, or something else.
test("a run completes only with the result of its own committed turn", async () => {
  const p = await project(database);
  let checked = 0;
  const record = p.f.fakes["session.recordTransition.v1"];
  assert.ok(record);
  p.f.fakes["session.recordTransition.v1"] = async (request) => {
    if (request.toState === "completed")
      for (const causeRef of ["invented", String((await turnsOf(p))[0]?.checkpoint_id)]) {
        const invented = { ...request, causeRef, effectSeq: 1000 };
        await assert.rejects(p.control["session.recordTransition.v1"](invented), refused("invalid_request"));
        checked++;
      }
    return record(request);
  };
  assert.equal((await lab.run(p.f)).result.variant, "completed");
  assert.equal(checked, 2);
});

// Why: a commit under a lost seal, for another batch or with an open question would be believed for ever.
test("a journal that isn't the sealed one, or that asks something, is refused before anything is written", async () => {
  for (const asks of ["waiting_for", "approval_requested", "message"] as const) {
    const asking = await project(database);
    const { fence, assemble, sealed } = steps(asking);
    const current = await fence();
    await assemble(current);
    const request = await sealed(current, asks === "message" ? { publicationSlot: 0 } : { turnOutcome: asks });
    await assert.rejects(asking.control["session.prepareCommit.v1"](request), refused("invalid_request"));
  }
  const p = await project(database);
  const { fence, assemble, sealed } = steps(p);
  const current = await fence();
  await assemble(current);
  const request = await sealed(current);
  const prepare = p.control["session.prepareCommit.v1"];
  const { journalRef } = request;
  const raw = p.host.journals.get(journalRef);
  const summary = p.host.summaries.get(journalRef);
  assert.ok(raw && summary);
  const changed = raw.replace('"stopReason":"end"', '"stopReason":"max_steps"');
  const other = refused("IDEMPOTENCY_CONFLICT");
  await assert.rejects(prepare({ ...request, batchId: "other" }), other);
  await assert.rejects(prepare({ ...request, journalDigest: `sha256:${"0".repeat(64)}` }), other);
  p.host.journals.set(journalRef, changed);
  await assert.rejects(prepare(request), other);
  // A journal of this turn, properly sealed, but for a batch that was never bound.
  const { execution } = JSON.parse(raw);
  const unbound = p.host.seal({ ...execution, batchId: "other" }, { wipCommit: head }).record;
  await assert.rejects(prepare({ ...request, batchId: "other", journalDigest: unbound.digest }), other);
  p.host.journals.set(journalRef, raw);
  p.host.summaries.set(journalRef, { ...summary, commitCount: 2 });
  const command = await prepare(request);
  const commit = p.control["session.commitTurn.v1"];
  await assert.rejects(commit(command), other);
  p.host.summaries.set(journalRef, summary);
  await assert.rejects(commit({ ...command, checkpointId: "other" }), other);
  p.host.journals.set(journalRef, changed);
  await assert.rejects(commit(command), other);
  // A valid journal of the same attempt and batch, but not the completion that was prepared.
  p.host.seal(execution, { turnOutcome: "continue", wipCommit: head });
  await assert.rejects(commit(command), other);
  const [row] = await turnsOf(p);
  assert.deepEqual([row?.reserved, row?.checkpoint_id], [true, null]);
  assert.deepEqual(await p.rows("select from public.change_summaries"), []);
});

// Why: two workers can hold the same commit after a timeout, and a new attempt can start in between.
test("of two commits one is stored, and a new attempt lets a whole one through or none", async (t) => {
  let onRead = () => {};
  const p: Project = await project(database, {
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
    assert.deepEqual(both[0], both[1]);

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
    assert.ok(next.status === "fulfilled");
    const { logicalTurn, fence: priorFence, journalDigest } = request;
    if (commit.status === "rejected") {
      refused("attempt_superseded")(commit.reason);
      kept.superseded++;
      const { projectId, assignmentId } = logicalTurn;
      const adoption = { variant: "adopt_completed_journal", turn: logicalTurn, priorFence, journalDigest } as const;
      const take = { requestId: crypto.randomUUID(), projectId, assignmentId, fence: next.value, adoption };
      const wrong = {
        ...take,
        adoption: { ...adoption, journalDigest: `sha256:${"0".repeat(64)}` as const },
      };
      await assert.rejects(control["session.reserveTurn.v1"](wrong), refused("invalid_request"));
      assert.deepEqual(await control["session.reserveTurn.v1"](take), logicalTurn);
      const again = await control["session.prepareCommit.v1"]({ ...request, fence: next.value });
      assert.equal(again.checkpointId, command.checkpointId);
      await control["session.commitTurn.v1"](again);
    } else kept.committed++;
    const { checkpointId } = command;
    assert.equal((await control["session.readTurn.v1"]({ logicalTurn, checkpointId })).turnOutcome, "result");
    current = next.value;
    await assemble(current);
  }
  const stored = await turnsOf(p);
  assert.equal(new Set(stored.map((row) => row.checkpoint_id)).size, races * 2);
  assert.equal(stored.length, races * 2);
  assert.ok(kept.committed && kept.superseded);
  t.diagnostic(`committed ${kept.committed}, taken over ${kept.superseded}`);
});
