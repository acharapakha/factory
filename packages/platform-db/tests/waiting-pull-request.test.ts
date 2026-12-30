import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { Pool } from "pg";
import * as db from "../src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const projectId = "10000000-0000-4000-8000-000000000001";
const stage = (itemId: string) => ({ itemId, traversalId: "publish" });
const waiting = { variant: "waiting" };
const refused = { variant: "refused", reason: "cannot_wait" };

async function session(paused = () => false) {
  const tickets = new Map<string, object>();
  const waits = new Map<string, Date | null>();
  let order = 0;
  let receipt: unknown;
  const effects: { published: boolean | null; uncertain: boolean } = { published: true, uncertain: false };
  function respond(sql: string, params: readonly unknown[]) {
    const id = String(params[0]);
    if (sql.includes("public.principals")) return [{ grant_kind: 1, lifecycle: 2, revision: 1 }];
    if (sql.includes("from public.projects")) return [{ lifecycle: 2 }];
    if (sql.includes("public.lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("from public.admission_policy"))
      return [{ mode: "auto", max_open: 1, revision: 1, draining: false }];
    if (sql.startsWith("insert into public.command_receipts")) {
      receipt = JSON.parse(String(params[5]));
      return [{}];
    }
    if (sql.includes("public.settle_receipt")) {
      if (!(receipt && typeof receipt === "object")) expect.unreachable();
      const field = params[1] === "applied" ? "resultingRef" : "decline";
      return [{ receipt: { ...receipt, disposition: params[1], [field]: JSON.parse(String(params[2])) } }];
    }
    if (sql.startsWith("insert into public.intakes") && params[4] !== null)
      tickets.set(String(params[5]), {
        record: JSON.parse(String(params[7])),
        ticket: JSON.parse(String(params[8])),
        item_id: params[5],
        try_number: params[4],
        work_type: params[6],
        repository: null,
        base_revision: null,
        status: "running",
        end_reason: null,
        undelivered: false,
      });
    if (sql.startsWith("insert into public.outbox")) return [{}];
    if (sql.includes("from public.intakes i")) {
      const row = tickets.get(String(params[1]));
      return params.length ? (row ? [row] : []) : [...tickets.values()];
    }
    if (sql.includes("as occupied")) return [{ occupied: "0" }];
    if (sql.includes("as claim_id"))
      return [
        {
          kind: "delivery",
          status: "running",
          claim_id: null,
          waiting: waits.has(id),
          requested: waits.get(id) instanceof Date,
        },
      ];
    if (sql.includes("from public.operations"))
      return [{ published: params[1] === null || effects.published, pending: effects.uncertain }];
    if (sql.includes("insert into public.delivery_waits")) {
      waits.set(id, null);
      return [{}];
    }
    if (sql.startsWith("update public.delivery_waits set requested_at")) {
      if (waits.get(id) === null) waits.set(id, new Date(++order));
      return [{}];
    }
    if (sql.startsWith("update public.delivery_waits set waiting_at")) {
      waits.delete(id);
      return [{}];
    }
    if (sql.includes("from public.delivery_waits"))
      return Array.from(waits, ([item_id, requested_at]) => ({ item_id, requested_at }));
    return [];
  }
  const pool: {
    connect(): Promise<{
      escapeLiteral(value: string): string;
      release(destroy: boolean): void;
      getTransactionStatus(): string | null;
      query(q: string | { text: string }, params: readonly unknown[]): Promise<unknown>;
    }>;
  } = Pool.prototype;
  spyOn(pool, "connect").mockImplementation(async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q !== "string") return { rows: respond(q.text, params) };
      if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
      return { rows: [{ unsafe: false }], command: q.toUpperCase() };
    },
  }));
  const store = db.openRepositories(
    {
      host: "local",
      port: 5432,
      database: "factory",
      password: { revealText: () => "test" },
      ready: { open: true },
      max: 1,
    },
    paused,
  );
  registerTestCleanup(() => store.close());
  const scope = await store.resolveScope(
    {
      kind: "client",
      actor: { instanceId: "local", actorId: "owner", kind: "human" },
      origin: "human",
      verifiedOwnerChannel: true,
      channel: "cli",
      principalScopeId: "owner",
      accountId: "account",
      sessionId: "session",
      clientId: "cli",
    },
    projectId,
  );
  if (!scope.ok) expect.unreachable();
  const ctx = scope.value;
  const start = (id: string) =>
    db.submitIntake(
      ctx,
      {
        commandId: crypto.randomUUID(),
        operationName: "SubmitIntake",
        target: id,
        preconditions: {},
        payload: { ticketRef: id },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: { variant: "root", correlationId: id },
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: id,
        workType: "task",
        ticket: {
          identifier: id,
          objective: {
            text: "quoted text",
            labels: { untrusted: true, sensitive: false, uSources: [id], sSources: [] },
          },
        },
      },
      () => ({ ok: true, value: { itemId: id } }),
      (reason) => ({ code: "invalid_request", recovery: { variant: "ref", recoveryRef: reason } }),
    );
  if ((await start("one")).disposition !== "applied") expect.unreachable();
  return {
    ctx,
    start,
    effects,
    wait: (id = "one", publication: string | null = "publication") =>
      db.startDeliveryWait(ctx, { ...stage(id), publication }),
    resume: (id = "one") => db.endDeliveryWait(ctx, stage(id)),
    places: () => db.readTogether(ctx, (read) => read.automaticPlaces()),
  };
}

describe("waiting pull request", () => {
  // Why: A pause blocks fresh starts even with a free place, leaving a running ticket and hand policy alone.
  it("blocks only new tickets until the version choice is withdrawn", async () => {
    let paused = false;
    const { ctx, start, wait, places, resume } = await session(() => paused);
    await wait();
    expect(await places()).toBe(1);
    paused = true;
    expect(await places()).toBe(0);
    expect((await start("two")).decline?.recovery).toMatchObject({ recoveryRef: "update_waiting" });
    expect((await db.readAdmission(ctx)).draining).toBe(false);
    expect(await db.readAfterStarts(ctx, async (read) => (await read.openIntakes()).map((row) => row.itemId))).toEqual([
      "one",
    ]);
    await resume();
    await wait();
    paused = false;
    expect((await start("two")).disposition).toBe("applied");
  });

  afterEach(() => {
    mock.restore();
  });

  // A published change can need days of review on a project with a single place.
  it("a second ticket starts while the first waits", async () => {
    const { ctx, start, wait, places } = await session();
    expect(await places()).toBe(0);
    expect<unknown>(await wait()).toStrictEqual(waiting);
    expect(await places()).toBe(1);
    if ((await start("two")).disposition !== "applied") expect.unreachable();
    expect((await start("three")).decline?.recovery).toStrictEqual({ variant: "ref", recoveryRef: "open_item:two" });
    expect((await db.readAdmission(ctx)).activeItemIds).toStrictEqual(["one", "two"]);
  });

  // The relay must not receive another start of the same ticket while its workflow is alive.
  it("a waiting ticket is still the running item", async () => {
    const { ctx, start, wait } = await session();
    await wait();
    if ((await start("one")).resultingRef?.kind !== "running_item") expect.unreachable();
    if ((await db.readOpenIntake(ctx))?.itemId !== "one") expect.unreachable();
    expect((await db.readTogether(ctx, (read) => read.ticketsAtWork("tracker"))).working.get("one")).toBe("one");
  });

  // A completed publication cannot settle another write whose result is still unknown.
  it("an uncertain push keeps the delivery in place", async () => {
    const { wait, effects, places } = await session();
    effects.uncertain = true;
    expect<unknown>(await wait()).toStrictEqual(refused);
    expect(await places()).toBe(0);
  });

  // A delivery claim alone says nothing about whether a pull request exists.
  it("waiting needs a completed publication", async () => {
    const { wait, effects } = await session();
    effects.published = false;
    expect<unknown>(await wait()).toStrictEqual(refused);
  });

  // A target branch can break before anything of the change was sent. What was sent must still be known first.
  it("a wait for the target branch needs no publication, only settled writes", async () => {
    const { wait, effects, places } = await session();
    effects.published = false;
    effects.uncertain = true;
    expect<unknown>(await wait("one", null)).toStrictEqual(refused);
    effects.uncertain = false;
    expect<unknown>(await wait("one", null)).toStrictEqual(waiting);
    expect(await places()).toBe(1);
  });

  // An unreadable observation cannot decide whether a publication is complete.
  it("missing publication evidence fails the read", async () => {
    const { wait, effects } = await session();
    effects.published = null;
    await expect(wait()).rejects.toBeInstanceOf(db.TransactionError);
  });

  // The next place must survive the gap between a departure and the next poll.
  it("a request to go on keeps new starts out until withdrawn", async () => {
    const { start, wait, resume, places } = await session();
    await wait();
    await start("two");
    expect(await resume()).toBe("waiting");
    await wait("two");
    expect(await places()).toBe(0);
    if ((await start("three")).disposition !== "declined") expect.unreachable();
    await wait();
    expect(await places()).toBe(1);
  });

  // Retrying a lost answer cannot move a ticket behind a later request.
  it("requests take places in first request order", async () => {
    const { start, wait, resume } = await session();
    await wait();
    await start("two");
    await wait("two");
    await start("three");
    expect(await resume("two")).toBe("waiting");
    expect(await resume()).toBe("waiting");
    expect(await resume("two")).toBe("waiting");
    await wait("three");
    expect(await resume()).toBe("waiting");
    expect(await resume("two")).toBe("granted");
    expect(await resume("two")).toBe("granted");
    expect(await resume()).toBe("waiting");
    await wait("two");
    expect(await resume()).toBe("granted");
  });

  // A lost grant may be retried after both times have already been cleared.
  it("a current delivery outside a wait already has its place", async () => {
    const { resume } = await session();
    expect(await resume()).toBe("granted");
  });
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
