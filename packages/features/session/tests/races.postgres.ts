// Many real races on a real PostgreSQL, run by packages/platform-db/tests/postgres.sh with the other feature proofs.
// Every choice comes from the printed seed: RACE_SEED repeats them, RACES sets how many races each test runs.
// The order in which the database serves concurrent calls is its own, so a repeat need not meet the same interleaving.
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer, connect as dial } from "node:net";
import { after, before, type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { AttemptRequest, Fence, LogicalTurn, TurnAbandonEvent, TurnCommit } from "@acharapakha/factory-contracts";
import { sessionActivities } from "@acharapakha/factory-features/session/activities";
import * as db from "@acharapakha/factory-platform-db";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { openDatabase, openStore, type Project, project, service, steps } from "./control-lab.ts";

const races = Number(process.env.RACES ?? 1000);
const seed = Number(process.env.RACE_SEED ?? randomInt(2 ** 31));
const at = "2026-01-01T00:00:00.000Z";
/** Races that run side by side. Each has a project of its own, so only its own calls contend. */
const LANES = 8;

let database: Awaited<ReturnType<typeof openDatabase>>;
const lanes: Lane[] = [];
before(async () => {
  database = await openDatabase(16);
  // One after another: `project` sets its project on the one client of the owner.
  for (let n = 0; n < LANES; n++) lanes.push(await openLane());
});
after(async () => {
  for (const lane of lanes) await lane.owner.end();
  await database?.close();
});

async function openLane() {
  // One client for each project, as the owner's login is bound to the project by a session setting.
  const p = await project(database);
  const owner = await operatorClient();
  await owner.query(`set app.project_id='${p.context.projectId}'`);
  const rows = async (text: string, ...values: unknown[]) => (await owner.query(text, values)).rows;
  await db.recordCapacityPool(p.context, {
    poolId: "pool",
    hostId: "host",
    profileId: "profile",
    provider: "provider",
    providerAccountRef: "account",
    totalSlots: 1,
    updatedAt: at,
  });
  return { p, owner, rows };
}
type Lane = Awaited<ReturnType<typeof openLane>>;

/** A small seeded generator (mulberry32). Each race has its own, so one race can be followed on its own. */
function random(race: number) {
  let state = (seed + Math.imul(race + 1, 0x9e3779b9)) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    chance: (p: number) => next() < p,
    pick: <T>(of: readonly T[]) => of[below(of.length)] ?? assert.fail(),
  };
}
type Random = ReturnType<typeof random>;

const tally = new Map<string, number>();
const count = (what: string) => tally.set(what, (tally.get(what) ?? 0) + 1);

/** Runs all races over the lanes and reports the seed. A failure names the seed and the race. */
async function inLanes(t: TestContext, race: (lane: Lane, random: Random, i: number) => Promise<void>) {
  t.diagnostic(`seed ${seed}, ${races} races`);
  // A test that failed before this one may have left a slot taken.
  for (const lane of lanes) await lane.rows("delete from public.capacity_reservations");
  tally.clear();
  let next = 0;
  let failure: Error | undefined;
  // Every lane ends its race before the test fails, or it would go on into the next test.
  await Promise.all(
    lanes.map(async (lane) => {
      while (next < races && !failure) {
        const i = next++;
        try {
          await race(lane, random(i), i);
        } catch (error) {
          failure = new Error(`race ${i} failed: repeat with RACE_SEED=${seed}`, { cause: error });
        }
      }
    }),
  );
  if (failure) throw failure;
  t.diagnostic([...tally].map(([what, n]) => `${what}: ${n}`).join(", "));
}

/** The answer of a call, or the code of its refusal. An error without a code is a fault of the test or the product. */
async function attempt<T>(call: Promise<T>) {
  try {
    return { ok: true as const, value: await call };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const code = "type" in error ? error.type : "code" in error ? error.code : undefined;
    if (typeof code !== "string") throw error;
    return { ok: false as const, code };
  }
}
function refusedAs(answer: Awaited<ReturnType<typeof attempt>>, ...codes: string[]) {
  assert.ok(!answer.ok, `expected ${codes}, got ${JSON.stringify(answer)}`);
  assert.ok(codes.includes(answer.code), `expected ${codes}, got ${answer.code}`);
}

const uuid = () => crypto.randomUUID();
const attemptId = () => uuid() as Fence["attemptId"];
type Variant = AttemptRequest["variant"];
function bumpOf(projectId: string, runId: string, variant: Variant): AttemptRequest {
  const base = { projectId, runId: runId as Fence["runId"], requestId: uuid() } as Omit<
    Extract<AttemptRequest, { variant: "stop" }>,
    "variant"
  >;
  if (variant === "new_attempt") return { ...base, variant, attemptId: attemptId() };
  if (variant === "fence") return { ...base, variant, fenceReason: "revoked" };
  return variant === "stop" ? { ...base, variant } : { ...base, variant };
}
const admission = ({ p }: Lane, assignmentId: string, fence: Fence, requestId: string) => ({
  projectId: p.context.projectId,
  runId: fence.runId,
  assignmentId: assignmentId as LogicalTurn["assignmentId"],
  fence,
  requestId,
  profileId: "profile",
});
const admit = (lane: Lane, request: ReturnType<typeof admission>) =>
  db.admitCapacitySlot(lane.p.context, request, { reservationId: uuid(), grantedAt: at, hostId: "host" });
const release = ({ p }: Lane, { runId, fence, requestId }: ReturnType<typeof admission>) =>
  db.releaseCapacitySlot(p.context, { projectId: p.context.projectId, runId, fence, requestId }, at);
const held = async ({ rows }: Lane) =>
  Number(
    (
      await rows(
        "select count(*) from public.capacity_reservations where released_at is null and reservation_id is not null",
      )
    )[0]?.count,
  );

/** The clean-up a turn may get after a bump, by the reason of the run's newest one. */
const cleanups: Record<Variant, readonly TurnAbandonEvent[]> = {
  new_attempt: ["fresh_rehydration", "failover_fresh_session"],
  successor: ["failover_fresh_session"],
  stop: ["stop_or_cancel"],
  fence: ["stop_or_cancel"],
};

// Why: an attempt that was replaced, stopped or fenced off may still be running. Whatever it sends late must be
// refused, the next run of the item must not write beside it, and the one slot of the host must not be lost or doubled.
test("fence, reserve and abandon race: only the newest attempt writes, and no slot is lost", async (t) => {
  await inLanes(t, async (lane, rng, i) => {
    const { p, rows } = lane;
    const { control } = p;
    const projectId = p.context.projectId;
    const assignmentId = `assignment-${i}` as LogicalTurn["assignmentId"];
    const reserve = (fence: Fence) =>
      control["session.reserveTurn.v1"]({ requestId: uuid(), projectId, assignmentId, fence });
    const wait = () => sleep(rng.below(12));

    interface Run {
      runId: Fence["runId"];
      /** Every bump that was answered, by its generation. */
      bumps: Map<number, { variant: Variant; fence: Fence }>;
      newest: number;
      /** Whether a new attempt was refused. */
      refused: boolean;
    }
    const run = (): Run => ({ runId: uuid() as Fence["runId"], bumps: new Map(), newest: 0, refused: false });
    /** `old` gives way to `next`, which is another run of the same assignment. */
    const [old, next] = [run(), run()];
    const slots: ReturnType<typeof admission>[] = [];
    const turns = new Map<number, Fence>();
    /** The answered calls that gave up the first turn of `old`. */
    const abandoned: { event: TurnAbandonEvent; generation: number; outdated: boolean }[] = [];

    async function bump(r: Run, variant: Variant) {
      const answer = await attempt(control["session.fenceAttempt.v1"](bumpOf(projectId, r.runId, variant)));
      if (!answer.ok) {
        // Only a successor ends a run's fence for good.
        refusedAs(answer, "attempt_superseded");
        // The successor's answer may still be on its way, so it is checked once every call is answered.
        if (variant === "new_attempt") r.refused = true;
        return undefined;
      }
      const fence = answer.value;
      assert.ok(!r.bumps.has(fence.generation), "two bumps got one generation");
      r.bumps.set(fence.generation, { variant, fence });
      r.newest = Math.max(r.newest, fence.generation);
      count(variant);
      return fence;
    }
    /** A write that begins after a newer generation was answered must be refused. */
    async function write<T>(r: Run, fence: Fence, call: () => Promise<T>, ...alsoRefused: string[]) {
      const outdated = r.newest > fence.generation;
      const answer = await attempt(call());
      if (outdated) refusedAs(answer, "attempt_superseded");
      else if (!answer.ok) refusedAs(answer, "attempt_superseded", ...alsoRefused);
      return answer;
    }
    async function take(r: Run, fence: Fence) {
      const answer = await write(r, fence, () => reserve(fence), "IDEMPOTENCY_CONFLICT");
      if (!answer.ok) return void count(`reserve refused ${answer.code}`);
      const seq = answer.value.logicalTurnSeq;
      assert.ok(!turns.has(seq), "one turn was reserved twice");
      turns.set(seq, fence);
      count("reserved");
      return answer.value;
    }
    async function slot(r: Run, fence: Fence) {
      const request = admission(lane, assignmentId, fence, uuid());
      slots.push(request);
      const answer = await write(r, fence, () => admit(lane, request));
      if (!answer.ok) return;
      count(`slot ${answer.value.variant}`);
      assert.ok((await held(lane)) <= 1, "the one slot was granted twice");
      if (answer.value.variant !== "granted") return;
      // The same request again takes no second slot, unless the attempt was replaced meanwhile.
      const repeat = await write(r, fence, () => admit(lane, request));
      if (repeat.ok) assert.deepEqual(repeat.value, answer.value);
    }
    async function abandon(r: Run, logicalTurn: LogicalTurn, fence: Fence) {
      const event = rng.pick<TurnAbandonEvent>(["fresh_rehydration", "failover_fresh_session", "stop_or_cancel"]);
      const outdated = r.newest > fence.generation;
      const answer = await attempt(control["session.abandonTurn.v1"]({ logicalTurn, fence, event }));
      if (!answer.ok) return refusedAs(answer, "attempt_superseded", "IDEMPOTENCY_CONFLICT");
      count("abandoned");
      abandoned.push({ event, generation: fence.generation, outdated });
    }

    const first = (await bump(old, "new_attempt")) ?? assert.fail();
    await steps(p, { runId: old.runId, assignmentId }).assemble(first);
    if (rng.chance(0.5)) await slot(old, first);
    const turn = rng.chance(0.7) ? await take(old, first) : undefined;

    const actors: Promise<unknown>[] = [];
    const later = (work: () => Promise<unknown>) => actors.push(wait().then(work));
    // Late calls of the first attempt.
    for (let n = 2 + rng.below(3); n > 0; n--)
      later(() => {
        const what = rng.pick(turn ? ["reserve", "abandon", "abandon", "slot"] : ["reserve", "reserve", "slot"]);
        if (what === "abandon" && turn) return abandon(old, turn, first);
        return what === "slot" ? slot(old, first) : take(old, first);
      });
    // Replacements of it, each of which goes on to write.
    for (let n = 1 + rng.below(3); n > 0; n--)
      later(async () => {
        const variant = rng.pick<Variant>(["new_attempt", "new_attempt", "stop", "fence", "successor"]);
        const fence = await bump(old, variant);
        if (!fence || variant !== "new_attempt") return;
        const assembled = await write(old, fence, () => steps(p, { runId: old.runId, assignmentId }).assemble(fence));
        if (!assembled.ok) return;
        await wait();
        await (rng.chance(0.5) ? take(old, fence) : slot(old, fence));
      });
    // The next run of the same assignment.
    later(async () => {
      const fence = (await bump(next, "new_attempt")) ?? assert.fail();
      await steps(p, { runId: next.runId, assignmentId }).assemble(fence);
      await wait();
      await Promise.all([take(next, fence), slot(next, fence)]);
    });
    await Promise.all(actors);

    // A replaced attempt may only give its turn up in a way that a later bump allows, or repeat how it was given up.
    // This is checked here, where every bump is answered and known.
    for (const { event, generation } of abandoned.filter((a) => a.outdated))
      assert.ok(
        [...old.bumps.values()].some((b) => b.fence.generation > generation && cleanups[b.variant].includes(event)) ||
          abandoned.some((a) => !a.outdated && a.event === event),
        `${event} was not allowed after ${[...old.bumps.values()].map((b) => b.variant)}`,
      );
    assert.ok(new Set(abandoned.map((a) => a.event)).size <= 1, "one turn was given up in two ways");

    // Once all is quiet, only the newest bump of a run may write, and only if it started an attempt.
    for (const r of [old, next]) {
      if (r.refused)
        assert.ok(
          [...r.bumps.values()].some((b) => b.variant === "successor"),
          "a run without a successor refused a new attempt",
        );
      const generations = [...r.bumps.keys()].sort((a, b) => a - b);
      assert.deepEqual(
        generations,
        generations.map((_, n) => n + 1),
        "a generation was skipped",
      );
      const [row] = await rows("select generation::int from public.run_fences where run_id=$1", r.runId);
      assert.equal(row?.generation, r.newest);
      for (const [generation, { variant, fence }] of r.bumps) {
        if (generation === r.newest && variant === "new_attempt") continue;
        await assert.rejects(admit(lane, admission(lane, assignmentId, fence, uuid())), { code: "attempt_superseded" });
        refusedAs(await attempt(reserve(fence)), "attempt_superseded");
      }
    }
    // The turns are numbered without a gap, and at most one of them is held.
    const stored = await rows(
      "select logical_turn_seq::int as seq, run_id, generation::int, reserved from public.turns where assignment_id=$1 order by 1",
      assignmentId,
    );
    assert.deepEqual(
      stored.map((row) => [row.seq, row.run_id, row.generation]),
      [...turns].sort(([a], [b]) => a - b).map(([seq, fence]) => [seq, fence.runId, fence.generation]),
    );
    assert.deepEqual(
      stored.map((row) => row.seq),
      stored.map((_, n) => n + 1),
    );
    assert.ok(stored.filter((row) => row.reserved).length <= 1);
    // Every slot comes back, and the next race can have it.
    assert.ok((await held(lane)) <= 1);
    for (const request of slots) await release(lane, request);
    assert.equal(await held(lane), 0, "a slot was lost");
  });
  for (const met of ["reserved", "abandoned", "slot granted", "slot unavailable", "successor", "stop"])
    assert.ok(tally.get(met), `no race met: ${met}`);
});

/** A turn that the agent finished and that waits for its commit. */
async function prepared(p: Project, ids: Parameters<typeof steps>[1] & object, fence: Fence, rng: Random) {
  const result = rng.chance(0.5);
  // A head of its own for every result, as each stores the change it made.
  const head = uuid().replaceAll("-", "").padEnd(40, "0");
  const request = await steps(p, ids).sealed(
    fence,
    result ? { wipCommit: head } : { turnOutcome: "continue" as const },
  );
  return p.control["session.prepareCommit.v1"](request);
}

// Why: a worker that timed out and its replacement send the same commit, and the next turn starts meanwhile.
test("commits of one turn and of the next race: each is stored once, in order, with one answer", async (t) => {
  await inLanes(t, async (lane, rng, i) => {
    const { p, rows } = lane;
    const { control } = p;
    const projectId = p.context.projectId;
    const ids = {
      runId: uuid() as Fence["runId"],
      assignmentId: `commit-${i}` as LogicalTurn["assignmentId"],
    };
    const { assemble } = steps(p, ids);
    const fence = await control["session.fenceAttempt.v1"](bumpOf(projectId, ids.runId, "new_attempt"));
    await assemble(fence);
    const wait = () => sleep(rng.below(8));
    const commit = async (command: TurnCommit) => {
      await wait();
      return control["session.commitTurn.v1"](command);
    };

    const first = await prepared(p, ids, fence, rng);
    const firsts = Array.from({ length: 1 + rng.below(3) }, () => commit(first));
    // A command that differs under the same checkpoint is never taken for a repeat.
    const other = wait().then(() =>
      attempt(control["session.commitTurn.v1"]({ ...first, batchId: `${first.batchId}-x` })),
    );
    const following = (async () => {
      // The next turn can't be reserved, which `prepared` does first, before the first one is committed.
      for (let tries = 0; ; tries++) {
        await wait();
        const answer = await attempt(prepared(p, ids, fence, rng));
        if (answer.ok) return answer.value;
        refusedAs(answer, "IDEMPOTENCY_CONFLICT");
        assert.ok(tries < 500, "the next turn was never free");
        count("next turn had to wait");
      }
    })();
    firsts.push(commit(first));
    const second = await following;
    const seconds = [commit(second), commit(second)];
    if (rng.chance(0.5)) firsts.push(commit(first));
    if (rng.chance(0.5)) seconds.push(commit(second));

    const answers = await Promise.all(firsts);
    const next = await Promise.all(seconds);
    for (const answer of answers) assert.deepEqual(answer, answers[0]);
    for (const answer of next) assert.deepEqual(answer, next[0]);
    refusedAs(await other, "IDEMPOTENCY_CONFLICT", "invalid_request");
    assert.ok((answers[0]?.committedAt ?? assert.fail()) <= (next[0]?.committedAt ?? assert.fail()));
    // A repeat long after gets the first answer too.
    assert.deepEqual(await control["session.commitTurn.v1"](first), answers[0]);
    const stored = await rows(
      "select logical_turn_seq::int as seq, checkpoint_id, reserved from public.turns where assignment_id=$1 order by 1",
      ids.assignmentId,
    );
    assert.deepEqual(stored, [
      { seq: 1, checkpoint_id: first.checkpointId, reserved: false },
      { seq: 2, checkpoint_id: second.checkpointId, reserved: false },
    ]);
    const receipts = await rows(
      "select count(*)::int as n from public.activity_results where operation='session.commitTurn.v1' and workflow_id=any($1)",
      [first, second].map((c) => `checkpoint/${c.checkpointId}`),
    );
    assert.equal(receipts[0]?.n, 2);
    count("turns committed");
  });
  assert.ok(tally.get("next turn had to wait"), "the next turn never raced the first commit");
});

/**
 * A way to the database that can be cut. Every piece of traffic is counted, in both directions, and the one with the
 * armed number is not passed on: a request then never reaches the database, or the answer to it never reaches us.
 */
async function cuttableProxy(port: number) {
  let cutAt = 0;
  let seen = 0;
  let cut: { side: "request" | "reply"; ended: Promise<unknown> } | undefined;
  const server = createServer((client) => {
    const upstream = dial(port, "127.0.0.1");
    const ended = once(upstream, "close");
    let dead = false;
    const pass = (side: "request" | "reply", chunk: string | Buffer) => {
      if (dead) return;
      if (++seen !== cutAt) return void (side === "request" ? upstream : client).write(chunk);
      dead = true;
      cut = { side, ended };
      client.destroy();
      // The database reads what was sent, meets the end and rolls back what is not committed.
      upstream.end();
    };
    client.on("data", (chunk) => pass("request", chunk)).on("close", () => upstream.end());
    upstream.on("data", (chunk) => pass("reply", chunk)).on("close", () => client.destroy());
    client.on("error", () => {});
    upstream.on("error", () => {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    port: address.port,
    close: () => server.close(),
    /** `at` is the number of the piece that is lost, counted from here. Zero cuts nothing. */
    arm(at: number) {
      cutAt = at;
      seen = 0;
      cut = undefined;
    },
    /** What was cut, once the database has ended the connection, so that nothing more can change. */
    async disarm() {
      cutAt = 0;
      await cut?.ended;
      return { side: cut?.side, seen };
    },
  };
}

/** A second worker of a lane's project, whose connection can be cut. */
async function openVictim({ p }: Lane) {
  const proxy = await cuttableProxy(Number(process.env.POSTGRES_PORT));
  const store = openStore(1, proxy.port);
  const scope = await store.resolveScope(service, p.context.projectId);
  assert.ok(scope.ok);
  const context = scope.value;
  const control = sessionActivities({
    context,
    files: p.host.files,
    tokenLifetimeMs: 60 * 60 * 1000,
    service: { ...service, build: "proof" },
    interruption: async () => undefined,
  });
  /** Connects, so that the pieces counted next are those of the call alone. */
  const connect = async (runId: Fence["runId"]) => {
    for (let tries = 0; ; tries++) {
      const answer = await attempt(db.readRunState(context, runId));
      if (answer.ok) return;
      assert.ok(tries < 5, "the victim can't connect again");
    }
  };
  return {
    proxy,
    connect,
    by: { context, control },
    async close() {
      await store.close();
      proxy.close();
    },
  };
}

const operations = ["fence", "reserve", "abandon", "commit", "admit", "release"] as const;
type Operation = (typeof operations)[number];
type Worker = Pick<Project, "context" | "control">;

/** A run that is ready for one operation, and everything that is needed to see what became of it. */
async function ready(lane: Lane, rng: Random, operation: Operation, name: string) {
  const { p, rows } = lane;
  const { control } = p;
  const projectId = p.context.projectId;
  const ids = { runId: uuid() as Fence["runId"], assignmentId: name as LogicalTurn["assignmentId"] };
  const { assignmentId } = ids;
  const fence = await control["session.fenceAttempt.v1"](bumpOf(projectId, ids.runId, "new_attempt"));
  await steps(p, ids).assemble(fence);
  const slot = admission(lane, assignmentId, fence, uuid());
  let variant: Variant = "new_attempt";
  let call: (worker: Worker) => Promise<unknown>;
  if (operation === "fence") {
    if (rng.chance(0.5)) await control["session.reserveTurn.v1"]({ requestId: uuid(), projectId, assignmentId, fence });
    variant = rng.pick<Variant>(["new_attempt", "stop", "fence", "successor"]);
    const request = bumpOf(projectId, ids.runId, variant);
    call = (worker) => worker.control["session.fenceAttempt.v1"](request);
  } else if (operation === "reserve") {
    const request = { requestId: uuid(), projectId, assignmentId, fence };
    call = (worker) => worker.control["session.reserveTurn.v1"](request);
  } else if (operation === "abandon") {
    const logicalTurn = await control["session.reserveTurn.v1"]({
      requestId: uuid(),
      projectId,
      assignmentId,
      fence,
    });
    const request = { logicalTurn, fence, event: "nothing_presented" } as const;
    call = (worker) => worker.control["session.abandonTurn.v1"](request);
  } else if (operation === "commit") {
    const command = await prepared(p, ids, fence, rng);
    call = (worker) => worker.control["session.commitTurn.v1"](command);
  } else if (operation === "admit") {
    const grant = { reservationId: uuid(), grantedAt: at, hostId: "host" };
    call = (worker) => db.admitCapacitySlot(worker.context, slot, grant);
  } else {
    await admit(lane, slot);
    const request = { projectId, runId: slot.runId, fence, requestId: slot.requestId };
    call = (worker) => db.releaseCapacitySlot(worker.context, request, at);
  }

  /** All that the operations can change, as it is stored. */
  const state = async () => ({
    fence: await rows("select generation::int, attempt_id, terminal from public.run_fences where run_id=$1", ids.runId),
    turns: await rows(
      `select logical_turn_seq::int as seq, generation::int, reserved, abandon_reason, checkpoint_id
       from public.turns where assignment_id=$1 order by 1`,
      assignmentId,
    ),
    slots: await rows(
      `select request_id, reservation_id is not null as granted, released_at is not null as released
       from public.capacity_reservations where run_id=$1 order by 1`,
      ids.runId,
    ),
  });

  /** The run, or after a successor the next one, takes a new attempt and finishes a turn with the slot. */
  async function goOn() {
    await release(lane, slot);
    const successor = variant === "successor" && (await state()).fence[0]?.terminal === true;
    const next = successor ? { ...ids, runId: uuid() as Fence["runId"] } : ids;
    const holding = await rows(
      "select logical_turn_seq::int as seq, generation::int, attempt_id from public.turns where assignment_id=$1 and reserved",
      assignmentId,
    );
    let current = successor
      ? undefined
      : await control["session.fenceAttempt.v1"](bumpOf(projectId, ids.runId, "new_attempt"));
    for (const row of holding) {
      const logicalTurn = { projectId, assignmentId, logicalTurnSeq: Number(row.seq) as LogicalTurn["logicalTurnSeq"] };
      const holder = {
        runId: ids.runId,
        generation: Number(row.generation),
        attemptId: row.attempt_id as Fence["attemptId"],
      };
      const event = successor ? "failover_fresh_session" : "fresh_rehydration";
      await control["session.abandonTurn.v1"]({ logicalTurn, fence: holder, event });
    }
    current ??= await control["session.fenceAttempt.v1"](bumpOf(projectId, next.runId, "new_attempt"));
    await steps(p, next).assemble(current);
    const after = admission(lane, assignmentId, current, uuid());
    assert.equal((await admit(lane, after)).variant, "granted", "the slot was lost");
    await control["session.commitTurn.v1"](await prepared(p, next, current, rng));
    assert.deepEqual(await release(lane, after), { variant: "released" });
    assert.equal(await held(lane), 0);
  }
  return { runId: ids.runId, call, state, goOn };
}

// Why: a worker can lose its connection at any moment, also just after the database committed. What is stored must
// then be all of the change or none of it, the repeated call must give one answer, and the work must go on.
test("a connection cut at any point leaves the state before or after the call, and the work goes on", async (t) => {
  const victims = await Promise.all(lanes.map(openVictim));
  t.after(() => Promise.all(victims.map((victim) => victim.close())));

  // How many pieces each operation sends and receives, so that the cut can fall on any of them.
  const lengths = new Map<Operation, number>();
  const [lane, victim] = [lanes[0] ?? assert.fail(), victims[0] ?? assert.fail()];
  for (const operation of operations) {
    const { runId, call, goOn } = await ready(lane, random(-1), operation, `length-${operation}`);
    await victim.connect(runId);
    victim.proxy.arm(0);
    await call(victim.by);
    lengths.set(operation, (await victim.proxy.disarm()).seen);
    await goOn();
  }
  t.diagnostic([...lengths].map(([operation, n]) => `${operation}: ${n} pieces`).join(", "));

  await inLanes(t, async (lane, rng, i) => {
    const { proxy, connect, by } = victims[lanes.indexOf(lane)] ?? assert.fail();
    const operation = operations[i % operations.length] ?? assert.fail();
    const { runId, call, state, goOn } = await ready(lane, rng, operation, `cut-${i}`);
    const before = await state();
    await connect(runId);
    // Half of the time another worker sends the same call meanwhile, as after a timeout.
    const rival = rng.chance(0.5);
    proxy.arm(1 + rng.below(lengths.get(operation) ?? assert.fail()));
    const [answer, other] = await Promise.all([
      call(by).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
      ),
      rival ? sleep(rng.below(6)).then(() => call(lane.p)) : undefined,
    ]);
    const { side } = await proxy.disarm();
    count(side ? `${side} lost` : "not cut");
    if (!answer.ok) {
      // A lost connection must never look like a refusal, or the workflow would give up.
      const { error } = answer;
      if (!(error instanceof db.TransactionError) || error.final) throw error;
      count(error.code);
    }
    const cut = await state();
    const repeated = await call(lane.p);
    const after = await state();
    assert.ok(!isDeepStrictEqual(before, after), `${operation} changed nothing`);
    if (answer.ok || rival) assert.deepEqual(cut, after, `${operation} answered before all of it was stored`);
    else if (isDeepStrictEqual(cut, before)) count("nothing stored");
    else {
      assert.deepEqual(cut, after, `${operation} left a state in between`);
      count("stored without an answer");
    }
    // A release says `released` once and `already_released` after that. Every other call repeats its answer.
    if (operation !== "release") {
      for (const given of [answer.ok ? answer.value : undefined, other])
        if (given !== undefined) assert.deepEqual(given, repeated);
      assert.deepEqual(await call(lane.p), repeated);
    } else assert.deepEqual(await call(lane.p), { variant: "already_released" });
    assert.deepEqual(await state(), after, "a repeat changed the state");
    await goOn();
  });
  for (const met of [
    "request lost",
    "reply lost",
    "unavailable",
    "uncertain",
    "nothing stored",
    "stored without an answer",
  ])
    assert.ok(tally.get(met), `no race met: ${met}`);
});
