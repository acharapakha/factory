// The control activities on a real PostgreSQL, run by packages/platform-db/tests/postgres.sh after the storage proofs.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Fence, TurnCommit } from "@acharapakha/factory-contracts";
import type { AllActivities } from "@acharapakha/factory-contracts/temporal";
import * as db from "@acharapakha/factory-platform-db";
import { ApplicationFailure } from "@temporalio/activity";
import { head, lost, openDatabase, type Project, project, untrusted } from "./control-lab.ts";
import { completion, Lab } from "./harness.ts";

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
  rows("select logical_turn_seq::int as seq, generation::int, reserved, checkpoint_id from public.turns order by 1");
function answer<N extends keyof AllActivities>({ answers }: Project, name: N) {
  const inputs = answers.filter((a) => a.name === name);
  assert.ok(inputs.length, `${name} was not called`);
  return inputs.map((a) => a.input as Parameters<AllActivities[N]>[0]);
}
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

// Why: the turn number is part of every message and evidence key of the turn.
test("a turn with no journal is taken over under the same number", async () => {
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
    p.f.executions.map((e) => [e.logicalTurn.logicalTurnSeq, e.fence.generation]),
    [
      [1, 1],
      [1, 2],
    ],
  );
  assert.deepEqual((await turnsOf(p)).length, 1);
});

// Why: a worker that was only slow must not write into the run that replaced it.
test("an attempt that comes late is refused everywhere and changes nothing", async () => {
  const p = await project(database);
  const run = p.f.fakes["session.runTurn.v1"];
  assert.ok(run);
  const late = async (old: Fence) => {
    const [reservation] = answer(p, "session.reserveTurn.v1");
    const [token] = answer(p, "session.bindRunToken.v1");
    const [first] = p.f.executions;
    assert.ok(reservation && token && first && token.fence.attemptId === old.attemptId);
    const { logicalTurn, batchId } = first;
    const { result } = p.host.seal(first, { wipCommit: head });
    assert.ok(result.variant === "completed");
    const { journalRef, journalDigest } = result;
    const stale = refused("attempt_superseded");
    const { control } = p;
    await assert.rejects(control["session.reserveTurn.v1"](reservation), stale);
    await assert.rejects(control["session.bindRunToken.v1"](token), stale);
    await assert.rejects(
      control["session.prepareCommit.v1"]({ logicalTurn, fence: old, batchId, journalRef, journalDigest }),
      stale,
    );
    await assert.rejects(
      control["session.abandonTurn.v1"]({ logicalTurn, fence: old, event: "nothing_presented" }),
      stale,
    );
    const command: TurnCommit = {
      ...(await control["session.prepareCommit.v1"]({
        logicalTurn,
        fence: { ...old, attemptId: p.f.executions[1]?.fence.attemptId ?? old.attemptId, generation: 2 },
        batchId,
        journalRef,
        journalDigest,
      })),
      fence: old,
    };
    await assert.rejects(control["session.commitTurn.v1"](command), stale);
  };
  p.f.fakes["session.runTurn.v1"] = async (execution) => {
    if (p.f.executions.length === 0) {
      p.f.executions.push(execution);
      return lost();
    }
    const done = await run(execution);
    const [first] = p.f.executions;
    assert.ok(first);
    await late(first.fence);
    return done;
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "completed");
  const [row] = await turnsOf(p);
  assert.deepEqual([row?.seq, row?.generation, row?.reserved], [1, 2, false]);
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
    // Like a real host, it ends only once the workflow has asked it to.
    await cancelled.promise;
    return completion(execution);
  };
  const { result } = await lab.run(p.f);
  assert.equal(result.variant, "cancelled");
  assert.deepEqual((await events(p)).slice(-2), ["run_cancelled", "interrupt_confirmed"]);
  const [row] = await p.rows("select reserved, abandon_reason from public.turns");
  assert.deepEqual(row, { reserved: false, abandon_reason: "stop_or_cancel" });
});

/** The steps of the workflow up to the sealed turn, without Temporal. */
function steps(p: Project) {
  const { control, f, host } = p;
  const { projectId, runId, itemId, traversalId, assignmentId, provider, profileId } = f.start;
  const fence = () =>
    control["session.fenceAttempt.v1"]({
      variant: "new_attempt",
      requestId: crypto.randomUUID(),
      attemptId: crypto.randomUUID() as Fence["attemptId"],
      projectId,
      runId,
    });
  async function assemble(current: Fence) {
    const record = f.fakes["session.recordAssembly.v1"];
    assert.ok(record);
    await record({
      ...{ projectId, itemId, traversalId, assignmentId, provider, profileId, fence: current },
      ...{ runtimeManifestRef: "resolved", selectionRevision: 2, sessionId: crypto.randomUUID() },
      ...{ roleMode: "default", purpose: "standard" },
    });
  }
  async function sealed(
    current: Fence,
    { publicationSlot, ...fields }: Parameters<typeof host.seal>[1] & { publicationSlot?: number } = {
      wipCommit: head,
    },
  ) {
    const reservation = { requestId: crypto.randomUUID(), projectId, assignmentId, fence: current };
    const logicalTurn = await control["session.reserveTurn.v1"](reservation);
    const bind = f.fakes["messaging.bindBatch.v1"];
    const batch = await bind?.({ logicalTurn, fence: current });
    assert.ok(batch && batch.variant !== "empty");
    const { batchId, objectiveRef } = batch;
    const execution = { logicalTurn, fence: current, batchId, objectiveRef, deliveryIds: [], possiblySeen: false };
    const { result } = host.seal(
      { ...execution, turnContentDigest: `sha256:${"b".repeat(64)}` },
      {
        ...fields,
        ...(publicationSlot !== undefined && { stagedRequests: [{ logicalTurn, publicationSlot }] }),
      },
    );
    assert.ok(result.variant === "completed");
    const { journalRef, journalDigest } = result;
    return { logicalTurn, fence: current, batchId, journalRef, journalDigest };
  }
  return { fence, assemble, sealed };
}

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
  await assert.rejects(prepare(request), other);
  // A file store that is away for a while is no refusal: the workflow repeats the call.
  p.host.summaries.delete(journalRef);
  await assert.rejects(prepare(request), { message: "summary_not_found" });
  assert.deepEqual(await p.rows("select from public.change_summaries"), []);

  p.host.summaries.set(journalRef, summary);
  const command = await prepare(request);
  const commit = p.control["session.commitTurn.v1"];
  await assert.rejects(commit({ ...command, checkpointId: "other" }), other);
  p.host.journals.set(journalRef, changed);
  await assert.rejects(commit(command), other);
  const [row] = await turnsOf(p);
  assert.deepEqual([row?.reserved, row?.checkpoint_id], [true, null]);
});

// Why: two workers can hold the same commit after a timeout, and a new attempt can start in between.
test("of two commits one is stored, and a new attempt lets a whole one through or none", async (t) => {
  const p = await project(database);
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
    // The first two rounds fix the order, so both ends are always proved. The others race.
    const replaced = i === 1 ? undefined : fence();
    if (i === 0) await replaced;
    const committing = control["session.commitTurn.v1"](command);
    if (i === 1) await committing;
    const [commit, next] = await Promise.allSettled([committing, replaced ?? fence()]);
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
  assert.ok(kept.committed && kept.superseded);
  t.diagnostic(`committed ${kept.committed}, taken over ${kept.superseded}`);
});
