// Many real races on a real PostgreSQL, run by packages/platform-db/tests/postgres.sh in a part of their own.
// Every choice comes from the printed seed: RACE_SEED repeats them, RACES sets how many races each test runs.
// The order in which the database serves concurrent calls is its own, so a repeat need not meet the same interleaving.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer, connect as dial, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import {
  type AttemptRequest,
  type Fence,
  type LogicalTurn,
  type TurnAbandonEvent,
  type TurnCommit,
  validateTurnCommit,
} from "@acharapakha/factory-contracts";
import { sessionActivities } from "@acharapakha/factory-features/session/activities";
import * as db from "@acharapakha/factory-platform-db";
import { operatorClient } from "@acharapakha/factory-testkit/postgres";
import { openDatabase, openStore, type Project, project, service, steps } from "./control-lab.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const races = Number(process.env.RACES ?? 1000);
const seed = Number(process.env.RACE_SEED ?? randomInt(2 ** 31));
const at = "2026-01-01T00:00:00.000Z";
/** Races that run side by side. Each has a project of its own, so only its own calls contend. */
const LANES = 8;
/** A test that hangs must fail before the job that runs it is stopped. */
const limit = { timeout: 240_000 };

let database: Awaited<ReturnType<typeof openDatabase>>;
const lanes: Lane[] = [];
/** Everything opened so far, the newest last, so that a set-up that fails halfway is closed too. */
const opened: (() => Promise<unknown>)[] = [];

async function openLane() {
  // One client for each project, as the owner's login is bound to the project by a session setting.
  const p = await project(database);
  const owner = await operatorClient();
  opened.push(() => owner.end());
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
    pick: <T>(of: readonly T[]) => of[below(of.length)] ?? expect.unreachable(),
  };
}
type Random = ReturnType<typeof random>;

const tally = new Map<string, number>();
const count = (what: string) => tally.set(what, (tally.get(what) ?? 0) + 1);

/** The answers of calls that run side by side. All of them have ended before the first failure is thrown. */
async function drained<const T extends readonly unknown[]>(calls: T) {
  await Promise.allSettled(calls);
  return Promise.all(calls);
}

/** Runs all races over the lanes and reports the seed. A failure names the seed and the race. */
async function inLanes(race: (lane: Lane, random: Random, i: number) => Promise<void>) {
  console.info(`seed ${seed}, ${races} races`);
  // A test that failed before this one may have left a slot taken.
  for (const lane of lanes) await lane.rows("delete from public.capacity_reservations");
  tally.clear();
  let next = 0;
  let failure: Error | undefined;
  // Every lane ends its race before the test fails, or it would go on into the next test.
  await Promise.all(
    lanes.map(async (lane) => {
      while (next < races && !failure && !new AbortController().signal.aborted) {
        const i = next++;
        try {
          await race(lane, random(i), i);
        } catch (error) {
          failure ??= new Error(`race ${i} failed: repeat with RACE_SEED=${seed}`, { cause: error });
        }
      }
    }),
  );
  if (failure) throw failure;
  console.info([...tally].map(([what, n]) => `${what}: ${n}`).join(", "));
}

const codeOf = (error: unknown) =>
  !(error instanceof Error) ? undefined : "type" in error ? error.type : "code" in error ? error.code : undefined;
/** The answer of a call, or the code of its refusal. An error without a code is a fault of the test or the product. */
async function attempt<T>(call: Promise<T>) {
  try {
    return { ok: true as const, value: await call };
  } catch (error) {
    const code = codeOf(error);
    if (typeof code !== "string") throw error;
    return { ok: false as const, code };
  }
}
/** A slow machine can keep a call waiting for a lock too long. It stored nothing then, and the product repeats it. */
async function repeated<T>(call: () => Promise<T>) {
  for (let tries = 1; ; tries++)
    try {
      return await call();
    } catch (error) {
      if (codeOf(error) !== "conflict" || tries === 3) throw error;
      count("repeated after a conflict");
    }
}
/** The project's calls as the product makes them. */
function repeating(p: Lane["p"]): Lane["p"] {
  const { "session.fenceAttempt.v1": fence, "session.reserveTurn.v1": reserve } = p.control;
  const { "session.abandonTurn.v1": abandon, "session.commitTurn.v1": commit } = p.control;
  return {
    ...p,
    control: {
      ...p.control,
      "session.fenceAttempt.v1": (request) => repeated(() => fence(request)),
      "session.reserveTurn.v1": (request) => repeated(() => reserve(request)),
      "session.abandonTurn.v1": (request) => repeated(() => abandon(request)),
      "session.commitTurn.v1": (request) => repeated(() => commit(request)),
    },
  };
}
function refusedAs(answer: Awaited<ReturnType<typeof attempt>>, ...codes: string[]) {
  if (answer.ok) expect.unreachable(`expected ${codes}, got ${JSON.stringify(answer)}`);
  if (!codes.includes(answer.code)) expect.unreachable(`expected ${codes}, got ${answer.code}`);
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

/** A turn that the agent finished and that waits for its commit. */
async function prepared(p: Project, ids: Parameters<typeof steps>[1] & object, fence: Fence, result: boolean) {
  // A head of its own for every result, as each stores the change it made.
  const head = uuid().replaceAll("-", "").padEnd(40, "0");
  const request = await steps(p, ids).sealed(
    fence,
    result ? { wipCommit: head } : { turnOutcome: "continue" as const },
  );
  return p.control["session.prepareCommit.v1"](request);
}

/**
 * Holds `first` in the middle of its transaction and lets it go once the database says that `second` waits for it.
 * `barrier` is what the owner does to stop `first`: after its own locks are taken, and before it commits.
 */
async function overlap<A, B>({ rows }: Lane, barrier: string, first: () => Promise<A>, second: () => Promise<B>) {
  const calls: Promise<unknown>[] = [];
  /** Starts a call and gives the process that serves it, once that one waits for `blocker` or else for the owner. */
  async function blocked(call: Promise<unknown>, blocker: unknown = null) {
    calls.push(call);
    let ended = false;
    const end = () => {
      ended = true;
    };
    call.then(end, end);
    // Storage gives up on a lock after five seconds.
    for (const deadline = Date.now() + 30_000; Date.now() < deadline && !ended; await sleep(2)) {
      const [row] = await rows(
        "select pid from pg_locks where not granted and coalesce($1::int,pg_backend_pid())=any(pg_blocking_pids(pid))",
        blocker,
      );
      if (row) return row.pid;
    }
    const which = blocker ? "The second" : "The first";
    if (!ended) return expect.unreachable(`${which} call never waited: ${barrier}`);
    // What it ended with says more than that it didn't wait.
    const cause = await call.catch((error: unknown) => error);
    throw new Error(`${which} call ended without waiting: ${barrier}`, { cause });
  }
  await rows("begin");
  try {
    await rows(barrier);
    const one = first();
    const pid = await blocked(one);
    const two = second();
    await blocked(two, pid);
    await rows("rollback");
    return await drained([one, two]);
  } finally {
    // Outside a transaction this only warns.
    await rows("rollback");
    await Promise.allSettled(calls);
  }
}

/**
 * A way to the database that can be cut. Every piece of traffic is counted, in both directions, and the one with the
 * armed number is not passed on: a request then never reaches the database, or the answer to it never reaches us.
 */
async function cuttableProxy(port: number) {
  let cutAt = 0;
  let seen = 0;
  let cut: { side: "request" | "reply"; ended: Promise<unknown> } | undefined;
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    const upstream = dial(port, "127.0.0.1");
    for (const socket of [client, upstream]) sockets.add(socket.on("close", () => sockets.delete(socket)));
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
  if (!(address && typeof address === "object")) expect.unreachable();
  return {
    port: address.port,
    async close() {
      const closed = once(server, "close");
      server.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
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

/** A second worker of a lane's project, whose connection can be cut. The end of the test closes it. */
async function openVictim({ p }: Lane) {
  const proxy = await cuttableProxy(Number(process.env.POSTGRES_PORT));
  const store = openStore(1, proxy.port);
  // The proxy comes first: a call that hangs would keep the store from closing.
  registerTestCleanup(() => proxy.close().then(store.close));
  const scope = await store.resolveScope(service, p.context.projectId);
  if (!scope.ok) expect.unreachable();
  const context = scope.value;
  const control = sessionActivities({
    modelPrices: [],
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
      if (!(tries < 5)) expect.unreachable("the victim can't connect again");
    }
  };
  return { proxy, connect, by: { context, control } };
}

const operations = ["fence", "reserve", "abandon", "commit", "admit", "release"] as const;
type Operation = (typeof operations)[number];
type Worker = Pick<Project, "context" | "control">;

/** A run whose first attempt can reserve a turn. */
async function started({ p }: Lane, name: string) {
  const ids = { runId: uuid() as Fence["runId"], assignmentId: name as LogicalTurn["assignmentId"] };
  const fence = await p.control["session.fenceAttempt.v1"](bumpOf(p.context.projectId, ids.runId, "new_attempt"));
  await steps(p, ids).assemble(fence);
  return { ids, fence };
}

/** All that the operations can change for one run, as it is stored: whole rows, by table. */
const stored = `select ${Object.entries({
  run_fences: "run_id=$1",
  attempts: "run_id=$1",
  runs: "run_id=$1",
  turns: "assignment_id=$2",
  turn_reservations: "assignment_id=$2",
  capacity_reservations: "run_id=$1",
  change_summaries: "head_revision=$3",
  activity_results: "workflow_id=$4",
})
  .map(
    ([table, of]) => `(select jsonb_agg(to_jsonb(r) order by r::text) from public.${table} r where ${of}) as ${table}`,
  )
  .join(",")}`;

/** A run that is ready for one operation, and everything that is needed to see what became of it. */
async function ready(lane: Lane, rng: Random, operation: Operation, name: string, longest = false) {
  const { p, rows } = lane;
  const { control } = p;
  const projectId = p.context.projectId;
  const { ids, fence } = await started(lane, name);
  const { assignmentId } = ids;
  const slot = admission(lane, assignmentId, fence, uuid());
  let variant: Variant = "new_attempt";
  let call: (worker: Worker) => Promise<unknown>;
  /** The tables that the operation writes, all of them or none. */
  let writes: string[];
  let head = "";
  let receipt = "";
  if (operation === "fence") {
    if (rng.chance(0.5)) await control["session.reserveTurn.v1"]({ requestId: uuid(), projectId, assignmentId, fence });
    if (!longest) variant = rng.pick<Variant>(["new_attempt", "stop", "fence", "successor"]);
    const request = bumpOf(projectId, ids.runId, variant);
    receipt = `fence/${request.requestId}`;
    writes = ["run_fences", ...(variant === "new_attempt" ? ["attempts"] : []), "activity_results"];
    call = (worker) => worker.control["session.fenceAttempt.v1"](request);
  } else if (operation === "reserve") {
    const request = { requestId: uuid(), projectId, assignmentId, fence };
    writes = ["turns", "turn_reservations"];
    call = (worker) => worker.control["session.reserveTurn.v1"](request);
  } else if (operation === "abandon") {
    const logicalTurn = await control["session.reserveTurn.v1"]({
      requestId: uuid(),
      projectId,
      assignmentId,
      fence,
    });
    const request = { logicalTurn, fence, event: "nothing_presented" } as const;
    writes = ["turns"];
    call = (worker) => worker.control["session.abandonTurn.v1"](request);
  } else if (operation === "commit") {
    const result = longest || rng.chance(0.5);
    const command = await prepared(p, ids, fence, result);
    receipt = `checkpoint/${command.checkpointId}`;
    writes = ["turns", "activity_results"];
    if (result) {
      head = p.host.summaries.get(command.journalRef)?.headRevision ?? expect.unreachable();
      writes.push("runs", "change_summaries");
    }
    call = (worker) => worker.control["session.commitTurn.v1"](command);
  } else if (operation === "admit") {
    writes = ["capacity_reservations"];
    // Every call proposes an ID of its own, as the activity does.
    call = (worker) =>
      db.admitCapacitySlot(worker.context, slot, { reservationId: uuid(), grantedAt: at, hostId: "host" });
  } else {
    await admit(lane, slot);
    const request = { projectId, runId: slot.runId, fence, requestId: slot.requestId };
    writes = ["capacity_reservations"];
    call = (worker) => db.releaseCapacitySlot(worker.context, request, at);
  }

  const state = async (): Promise<Record<string, unknown>> =>
    (await rows(stored, ids.runId, assignmentId, head, receipt))[0] ?? expect.unreachable();

  /** Once the call was answered, the run, or after a successor the next one, takes a new attempt and finishes a turn with the slot. */
  async function goOn() {
    await release(lane, slot);
    const successor = variant === "successor";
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
    const afterAll = admission(lane, assignmentId, current, uuid());
    expect((await admit(lane, afterAll)).variant, "the slot was lost").toBe("granted");
    await control["session.commitTurn.v1"](await prepared(p, next, current, rng.chance(0.5)));
    expect(await release(lane, afterAll)).toStrictEqual({ variant: "released" });
    expect(await held(lane)).toBe(0);
  }
  return { runId: ids.runId, call, writes: writes.sort(), state, goOn };
}

describe("races", () => {
  beforeAll(async () => {
    database = await openDatabase(16);
    opened.push(database.close);
    // One after another: `project` sets its project on the one client of the owner.
    for (let n = 0; n < LANES; n++) lanes.push(await openLane());
  }, limit);

  afterAll(async () => {
    for (const close of opened.reverse()) await close();
  }, limit);

  // Why: an attempt that was replaced, stopped or fenced off may still be running. Whatever it sends late must be
  // refused, the next run of the item must not write beside it, and the one slot of the host must not be lost or doubled.
  it(
    "fence, reserve and abandon race: only the newest attempt writes, and no slot is lost",
    async () => {
      await inLanes(async (lane, rng, i) => {
        const { rows } = lane;
        const p = repeating(lane.p);
        const { control } = p;
        const projectId = p.context.projectId;
        const assignmentId = `assignment-${i}` as LogicalTurn["assignmentId"];
        const reserve = (fence: Fence) =>
          control["session.reserveTurn.v1"]({ requestId: uuid(), projectId, assignmentId, fence });
        const wait = () => sleep(rng.below(12));

        interface Run {
          runId: Fence["runId"];
          /** Every bump that was answered, by its generation. */
          bumps: Map<number, { variant: Variant; fence: Fence; began: number }>;
          newest: number;
          /** Whether a new attempt was refused. */
          refused: boolean;
        }
        const run = (): Run => ({ runId: uuid() as Fence["runId"], bumps: new Map(), newest: 0, refused: false });
        /** `old` gives way to `next`, which is another run of the same assignment. */
        const [old, next] = [run(), run()];
        const slots: ReturnType<typeof admission>[] = [];
        const turns = new Map<number, Fence>();
        /** The answered calls that gave up the first turn of `old`. `newest` was answered before the call began. */
        const abandoned: {
          event: TurnAbandonEvent;
          newest: number;
          outdated: boolean;
          began: number;
          ended: number;
        }[] = [];
        /** Orders the beginnings and ends of calls. */
        let clock = 0;

        async function bump(r: Run, variant: Variant) {
          const began = ++clock;
          const answer = await attempt(control["session.fenceAttempt.v1"](bumpOf(projectId, r.runId, variant)));
          if (!answer.ok) {
            // Only a successor ends a run's fence for good.
            refusedAs(answer, "attempt_superseded");
            // The successor's answer may still be on its way, so it is checked once every call is answered.
            if (variant === "new_attempt") r.refused = true;
            return undefined;
          }
          const fence = answer.value;
          if (r.bumps.has(fence.generation)) expect.unreachable("two bumps got one generation");
          r.bumps.set(fence.generation, { variant, fence, began });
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
          if (turns.has(seq)) expect.unreachable("one turn was reserved twice");
          turns.set(seq, fence);
          count("reserved");
          return answer.value;
        }
        async function slot(r: Run, fence: Fence) {
          const request = admission(lane, assignmentId, fence, uuid());
          slots.push(request);
          const answer = await write(r, fence, () => repeated(() => admit(lane, request)));
          if (!answer.ok) return;
          count(`slot ${answer.value.variant}`);
          if (!((await held(lane)) <= 1)) expect.unreachable("the one slot was granted twice");
          if (answer.value.variant !== "granted") return;
          // The same request again takes no second slot, unless the attempt was replaced meanwhile.
          const repeat = await write(r, fence, () => repeated(() => admit(lane, request)));
          if (repeat.ok) expect(repeat.value).toStrictEqual(answer.value);
        }
        async function abandon(r: Run, logicalTurn: LogicalTurn, fence: Fence) {
          const event = rng.pick<TurnAbandonEvent>(["fresh_rehydration", "failover_fresh_session", "stop_or_cancel"]);
          const { newest } = r;
          const began = ++clock;
          const answer = await attempt(control["session.abandonTurn.v1"]({ logicalTurn, fence, event }));
          if (!answer.ok) return refusedAs(answer, "attempt_superseded", "IDEMPOTENCY_CONFLICT");
          count("abandoned");
          abandoned.push({ event, newest, outdated: newest > fence.generation, began, ended: ++clock });
        }

        const first = (await bump(old, "new_attempt")) ?? expect.unreachable();
        await repeated(() => steps(p, { runId: old.runId, assignmentId }).assemble(first));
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
            const assembled = await write(old, fence, () =>
              repeated(() => steps(p, { runId: old.runId, assignmentId }).assemble(fence)),
            );
            if (!assembled.ok) return;
            await wait();
            await (rng.chance(0.5) ? take(old, fence) : slot(old, fence));
          });
        // The next run of the same assignment.
        later(async () => {
          const fence = (await bump(next, "new_attempt")) ?? expect.unreachable();
          await repeated(() => steps(p, { runId: next.runId, assignmentId }).assemble(fence));
          await wait();
          await drained([take(next, fence), slot(next, fence)]);
        });
        await drained(actors);
        // One more late call: when it begins every bump is answered, so only the newest one can allow it.
        if (turn) await abandon(old, turn, first);

        // A replaced attempt may only give its turn up in a way that the run's newest bump allows, or repeat how it was given
        // up. That bump is the newest one answered before the call began, or one that was still under way during the call.
        // This is checked here, where every bump is answered and known.
        const allowed = ({ event, newest, outdated, ended }: (typeof abandoned)[number]) =>
          !outdated ||
          [...old.bumps].some(([n, b]) => n >= newest && b.began < ended && cleanups[b.variant].includes(event));
        for (const { event, ended } of abandoned)
          if (!abandoned.some((a) => a.event === event && a.began < ended && allowed(a)))
            expect.unreachable(`${event} was not allowed after ${[...old.bumps.values()].map((b) => b.variant)}`);
        if (!(new Set(abandoned.map((a) => a.event)).size <= 1))
          expect.unreachable("one turn was given up in two ways");

        // Once all is quiet, only the newest bump of a run may write, and only if it started an attempt.
        for (const r of [old, next]) {
          if (r.refused)
            if (![...r.bumps.values()].some((b) => b.variant === "successor"))
              expect.unreachable("a run without a successor refused a new attempt");
          const generations = [...r.bumps.keys()].sort((a, b) => a - b);
          expect(generations, "a generation was skipped").toStrictEqual(generations.map((_, n) => n + 1));
          const [row] = await rows("select generation::int from public.run_fences where run_id=$1", r.runId);
          expect(row?.generation).toBe(r.newest);
          for (const [generation, { variant, fence }] of r.bumps) {
            if (generation === r.newest && variant === "new_attempt") continue;
            await expect(admit(lane, admission(lane, assignmentId, fence, uuid()))).rejects.toMatchObject({
              code: "attempt_superseded",
            });
            refusedAs(await attempt(reserve(fence)), "attempt_superseded");
          }
        }
        // The turns are numbered without a gap, and at most one of them is held.
        const stored = await rows(
          `select logical_turn_seq::int as seq, run_id, generation::int, reserved, abandon_reason
       from public.turns where assignment_id=$1 order by 1`,
          assignmentId,
        );
        expect(stored.map((row) => [row.seq, row.run_id, row.generation, row.abandon_reason])).toStrictEqual(
          [...turns]
            .sort(([a], [b]) => a - b)
            .map(([seq, fence]) => {
              const reason = seq === turn?.logicalTurnSeq ? abandoned[0]?.event : undefined;
              return [seq, fence.runId, fence.generation, reason ?? null];
            }),
        );
        expect(stored.map((row) => row.seq)).toStrictEqual(stored.map((_, n) => n + 1));
        if (!(stored.filter((row) => row.reserved).length <= 1)) expect.unreachable();
        // Every slot comes back, and the next race can have it.
        if (!((await held(lane)) <= 1)) expect.unreachable();
        for (const request of slots) {
          const result = await release(lane, request);
          if (result.variant !== "stale_generation") continue;
          const run = request.runId === old.runId ? old : next;
          const latest = run.bumps.get(result.currentGeneration);
          if (!(latest?.variant === "new_attempt")) expect.unreachable();
          if (!(latest.fence.generation > request.fence.generation)) expect.unreachable();
          expect(await held(lane)).toBe(1);
          expect(await release(lane, { ...request, fence: latest.fence })).toStrictEqual({ variant: "released" });
        }
        expect(await held(lane), "a slot was lost").toBe(0);
      });
      for (const met of ["reserved", "abandoned", "slot granted", "slot unavailable", "successor", "stop"])
        if (!tally.get(met)) expect.unreachable(`no race met: ${met}`);
    },
    limit,
  );

  // Why: a worker that timed out and its replacement send the same commit, and the next turn starts meanwhile.
  it(
    "commits of one turn and of the next race: each is stored once, in order, with one answer",
    async () => {
      await inLanes(async (lane, rng, i) => {
        const { rows } = lane;
        const p = repeating(lane.p);
        const { control } = p;
        const projectId = p.context.projectId;
        const ids = {
          runId: uuid() as Fence["runId"],
          assignmentId: `commit-${i}` as LogicalTurn["assignmentId"],
        };
        const { assemble } = steps(p, ids);
        const fence = await control["session.fenceAttempt.v1"](bumpOf(projectId, ids.runId, "new_attempt"));
        await repeated(() => assemble(fence));
        const wait = () => sleep(rng.below(8));
        const calls: Promise<unknown>[] = [];
        /** Starts a call. It is waited for also when the race fails before it asks for the answer. */
        const start = <T>(work: () => Promise<T>) => {
          const call = wait().then(work);
          calls.push(call);
          call.catch(() => {});
          return call;
        };
        const commit = (command: TurnCommit) => start(() => control["session.commitTurn.v1"](command));

        const first = await prepared(p, ids, fence, rng.chance(0.5));
        // A command that differs under the same checkpoint is never taken for a repeat.
        const altered = { ...first, batchId: `${first.batchId}-x` };
        if (!validateTurnCommit(altered)) expect.unreachable();
        const firsts = Array.from({ length: 1 + rng.below(3) }, () => commit(first));
        const other = start(() => attempt(control["session.commitTurn.v1"](altered)));
        async function following() {
          // The next turn can't be reserved, which `prepared` does first, before the first one is committed.
          for (let tries = 0; ; tries++) {
            const answer = await attempt(prepared(p, ids, fence, rng.chance(0.5)));
            if (answer.ok) return answer.value;
            refusedAs(answer, "IDEMPOTENCY_CONFLICT");
            if (!(tries < 500)) expect.unreachable("the next turn was never free");
            count("next turn had to wait");
            await wait();
          }
        }
        const waiting = start(following);
        firsts.push(commit(first));
        let second: TurnCommit;
        const seconds: typeof firsts = [];
        try {
          second = await waiting;
          seconds.push(commit(second), commit(second));
          if (rng.chance(0.5)) firsts.push(commit(first));
          if (rng.chance(0.5)) seconds.push(commit(second));
        } finally {
          await Promise.allSettled(calls);
        }

        const answers = await Promise.all(firsts);
        const next = await Promise.all(seconds);
        for (const answer of answers) expect<unknown>(answer).toStrictEqual(answers[0]);
        for (const answer of next) expect<unknown>(answer).toStrictEqual(next[0]);
        refusedAs(await other, "IDEMPOTENCY_CONFLICT");
        if (!((answers[0]?.committedAt ?? expect.unreachable()) <= (next[0]?.committedAt ?? expect.unreachable())))
          expect.unreachable();
        // A repeat long after gets the first answer too.
        expect<unknown>(await control["session.commitTurn.v1"](first)).toStrictEqual(answers[0]);
        const stored = await rows(
          "select logical_turn_seq::int as seq, checkpoint_id, reserved from public.turns where assignment_id=$1 order by 1",
          ids.assignmentId,
        );
        expect(stored).toStrictEqual([
          { seq: 1, checkpoint_id: first.checkpointId, reserved: false },
          { seq: 2, checkpoint_id: second.checkpointId, reserved: false },
        ]);
        const receipts = await rows(
          "select count(*)::int as n from public.activity_results where operation='session.commitTurn.v1' and workflow_id=any($1)",
          [first, second].map((c) => `checkpoint/${c.checkpointId}`),
        );
        if (receipts[0]?.n !== 2) expect.unreachable();
        count("turns committed");
      });
      if (!tally.get("next turn had to wait")) expect.unreachable("the next turn never raced the first commit");
    },
    limit,
  );

  // Why: the calls of a random race may by chance run one after another. Here the database itself confirms that the second
  // call waited for the first one, in each order that decides who may write.
  it(
    "a call that has to wait for another one goes by what that one stored",
    async () => {
      const lane = lanes[0] ?? expect.unreachable();
      const { control, context } = lane.p;
      const { projectId } = context;
      const stop = (table: string) => `lock table public.${table} in share mode`;
      // A test that failed before this one may have left a slot taken.
      await lane.rows("delete from public.capacity_reservations");
      let n = 0;
      const begin = () => started(lane, `overlap-${n++}`);
      type Started = Awaited<ReturnType<typeof begin>>;
      const replace = ({ ids }: Started) =>
        control["session.fenceAttempt.v1"](bumpOf(projectId, ids.runId, "new_attempt"));
      const reserve = ({ ids, fence }: Started) =>
        control["session.reserveTurn.v1"]({ requestId: uuid(), projectId, assignmentId: ids.assignmentId, fence });
      const abandon = (logicalTurn: LogicalTurn, { fence }: Started) =>
        control["session.abandonTurn.v1"]({ logicalTurn, fence, event: "stop_or_cancel" });
      const slot = ({ ids, fence }: Started) => admission(lane, ids.assignmentId, fence, uuid());
      const turnsOf = ({ ids }: Started) =>
        lane.rows(
          `select logical_turn_seq::int as seq, run_id, reserved, abandon_reason, checkpoint_id is not null as committed
       from public.turns where assignment_id=$1 order by 1`,
          ids.assignmentId,
        );
      const turnOf = ({ ids }: Started, seq = 1) => ({
        seq,
        run_id: ids.runId,
        reserved: true,
        abandon_reason: null as string | null,
        committed: false,
      });

      // The replacement comes first: what the old attempt sent meanwhile is refused.
      {
        const run = await begin();
        const [next, late] = await overlap(
          lane,
          stop("attempts"),
          () => replace(run),
          () => attempt(reserve(run)),
        );
        if (next.generation !== 2) expect.unreachable();
        refusedAs(late, "attempt_superseded");
        expect(await turnsOf(run)).toStrictEqual([]);
      }
      {
        const run = await begin();
        const turn = await reserve(run);
        const [, late] = await overlap(
          lane,
          stop("attempts"),
          () => replace(run),
          () => attempt(abandon(turn, run)),
        );
        refusedAs(late, "attempt_superseded");
        expect(await turnsOf(run)).toStrictEqual([turnOf(run)]);
      }
      {
        const run = await begin();
        const command = await prepared(lane.p, run.ids, run.fence, true);
        const [, late] = await overlap(
          lane,
          stop("attempts"),
          () => replace(run),
          () => attempt(control["session.commitTurn.v1"](command)),
        );
        refusedAs(late, "attempt_superseded");
        expect(await turnsOf(run)).toStrictEqual([turnOf(run)]);
      }
      {
        const run = await begin();
        const [, late] = await overlap(
          lane,
          stop("attempts"),
          () => replace(run),
          () => attempt(admit(lane, slot(run))),
        );
        refusedAs(late, "attempt_superseded");
        expect(await held(lane)).toBe(0);
      }
      {
        const run = await begin();
        const fences = await overlap(
          lane,
          stop("attempts"),
          () => replace(run),
          () => replace(run),
        );
        expect(fences.map((fence) => fence.generation)).toStrictEqual([2, 3]);
      }

      // The old attempt comes first: its write stays, and the replacement follows it.
      {
        const run = await begin();
        const [, next] = await overlap(
          lane,
          stop("turns"),
          () => reserve(run),
          () => replace(run),
        );
        if (next.generation !== 2) expect.unreachable();
        expect(await turnsOf(run)).toStrictEqual([turnOf(run)]);
      }
      {
        const run = await begin();
        const turn = await reserve(run);
        const [, next] = await overlap(
          lane,
          stop("turns"),
          () => abandon(turn, run),
          () => replace(run),
        );
        if (next.generation !== 2) expect.unreachable();
        expect(await turnsOf(run)).toStrictEqual([
          { ...turnOf(run), reserved: false, abandon_reason: "stop_or_cancel" },
        ]);
      }

      // Two runs want the turn of one assignment, and two want the one slot.
      {
        const run = await begin();
        const rival = await started(lane, run.ids.assignmentId);
        const [, refused] = await overlap(
          lane,
          stop("turn_reservations"),
          () => reserve(run),
          () => attempt(reserve(rival)),
        );
        refusedAs(refused, "IDEMPOTENCY_CONFLICT");
        expect(await turnsOf(run)).toStrictEqual([turnOf(run)]);
      }
      {
        const [one, two] = [slot(await begin()), slot(await begin())];
        const [granted, refused] = await overlap(
          lane,
          stop("capacity_reservations"),
          () => admit(lane, one),
          () => admit(lane, two),
        );
        if (granted.variant !== "granted") expect.unreachable();
        expect(refused).toStrictEqual({ variant: "unavailable", reason: "no_slot", heldBy: [one.runId] });
        for (const request of [one, two]) await release(lane, request);
      }

      // A commit is sent twice, and the next turn is reserved before the commit has ended.
      {
        const run = await begin();
        const command = await prepared(lane.p, run.ids, run.fence, true);
        const [answer, repeated] = await overlap(
          lane,
          stop("turns"),
          () => control["session.commitTurn.v1"](command),
          () => control["session.commitTurn.v1"](command),
        );
        expect(repeated).toStrictEqual(answer);
        expect(await turnsOf(run)).toStrictEqual([{ ...turnOf(run), reserved: false, committed: true }]);
      }
      {
        const run = await begin();
        const command = await prepared(lane.p, run.ids, run.fence, true);
        // A second row with the same checkpoint stops the commit only after it has written the turn.
        const taken = JSON.stringify({ logical_turn_seq: 99, reserved: false, checkpoint_id: command.checkpointId });
        const [, next] = await overlap(
          lane,
          `insert into public.turns select (jsonb_populate_record(t,'${taken}')).* from public.turns t
       where assignment_id='${run.ids.assignmentId}'`,
          () => control["session.commitTurn.v1"](command),
          () => reserve(run),
        );
        if (next.logicalTurnSeq !== 2) expect.unreachable();
        expect(await turnsOf(run)).toStrictEqual([
          { ...turnOf(run), reserved: false, committed: true },
          turnOf(run, 2),
        ]);
      }
    },
    limit,
  );

  // Why: a worker can lose its connection at any moment, also just after the database committed. What is stored must
  // then be all of the change or none of it, the repeated call must give one answer, and the work must go on.
  it(
    "a connection cut at any point leaves the state before or after the call, and the work goes on",
    async () => {
      const victims = await drained(lanes.map((lane) => openVictim(lane)));

      // How many pieces each operation sends and receives, so that the cut can fall on any of them.
      const lengths = new Map<Operation, number>();
      const [lane, victim] = [lanes[0] ?? expect.unreachable(), victims[0] ?? expect.unreachable()];
      for (const operation of operations) {
        const { runId, call, goOn } = await ready(lane, random(-1), operation, `length-${operation}`, true);
        await victim.connect(runId);
        victim.proxy.arm(0);
        await call(victim.by);
        lengths.set(operation, (await victim.proxy.disarm()).seen);
        await goOn();
      }
      console.info([...lengths].map(([operation, n]) => `${operation}: ${n} pieces`).join(", "));

      /** One call whose connection is to be cut. Says whether it was: the piece with the armed number may never come. */
      async function cutOnce(lane: Lane, rng: Random, operation: Operation, name: string) {
        const { proxy, connect, by } = victims[lanes.indexOf(lane)] ?? expect.unreachable();
        const { runId, call, writes, state, goOn } = await ready(lane, rng, operation, name);
        const beforeAll = await state();
        await connect(runId);
        // Half of the time another worker sends the same call meanwhile, as after a timeout.
        const rival = rng.chance(0.5);
        proxy.arm(1 + rng.below(lengths.get(operation) ?? expect.unreachable()));
        const [answer, other] = await drained([
          call(by).then(
            (value) => ({ ok: true as const, value }),
            (error: unknown) => ({ ok: false as const, error }),
          ),
          rival ? sleep(rng.below(6)).then(() => call(lane.p)) : undefined,
        ]);
        const { side } = await proxy.disarm();
        count(side ? `${operation} ${side} lost` : "not cut");
        const cut = await state();
        const repeated = await call(lane.p);
        const afterAll = await state();
        const changed = Object.keys(afterAll).filter((table) => !isDeepStrictEqual(beforeAll[table], afterAll[table]));
        expect(changed.sort(), `${operation} did not store all of its change`).toStrictEqual(writes);
        const nothing = isDeepStrictEqual(cut, beforeAll);
        if (!nothing) expect(cut, `${operation} left a state in between`).toStrictEqual(afterAll);
        if (answer.ok || rival) if (nothing) expect.unreachable(`${operation} answered before it was stored`);
        if (!answer.ok) {
          // A lost connection must never look like a refusal, or the workflow would give up.
          const { error } = answer;
          if (!(error instanceof db.TransactionError)) throw error;
          if (!side) expect.unreachable(`${operation} failed as ${error.code} on a whole connection`);
          if (!["unavailable", "uncertain"].includes(error.code))
            expect.unreachable(`${operation} failed as ${error.code}`);
          count(error.code);
          // `unavailable` promises that nothing was committed. With a rival the change can be that one's.
          if (!rival) {
            if (!(nothing || error.code === "uncertain"))
              expect.unreachable(`${operation} was stored, but failed as ${error.code}`);
            count(nothing ? "nothing stored" : "stored without an answer");
          }
        }
        // A release says `released` once and `already_released` after that. Every other call repeats its answer.
        if (operation !== "release") {
          for (const given of [answer.ok ? answer.value : undefined, other])
            if (given !== undefined) expect<unknown>(given).toStrictEqual(repeated);
          expect(await call(lane.p)).toStrictEqual(repeated);
        } else expect(await call(lane.p)).toStrictEqual({ variant: "already_released" });
        if (operation === "admit") {
          const grants = await lane.rows(
            "select reservation_id from public.capacity_reservations where run_id=$1",
            runId,
          );
          const reservationIds = grants.map((row) => row.reservation_id);
          expect(repeated).toStrictEqual({ variant: "granted", reservationIds, generation: 1, hostId: "host" });
        }
        expect(await state(), "a repeat changed the state").toStrictEqual(afterAll);
        await goOn();
        return side !== undefined;
      }

      // Only a call that was cut counts as a race.
      await inLanes(async (lane, rng, i) => {
        const operation = operations[i % operations.length] ?? expect.unreachable();
        for (let tries = 0; !(await cutOnce(lane, rng, operation, `cut-${i}-${tries}`)); tries++)
          if (!(tries < 20)) expect.unreachable(`${operation} was never cut`);
      });
      const sides = operations.flatMap((operation) => [`${operation} request lost`, `${operation} reply lost`]);
      for (const met of [...sides, "unavailable", "uncertain", "nothing stored", "stored without an answer"])
        if (!tally.get(met)) expect.unreachable(`no race met: ${met}`);
    },
    limit,
  );
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
