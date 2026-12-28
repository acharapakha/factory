import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { Pool } from "pg";
import * as db from "../src/index.ts";

const projectId = "10000000-0000-4000-8000-000000000001";
const stage = (itemId: string) => ({ itemId, traversalId: "publish" });
const waiting = { variant: "waiting" };
const refused = { variant: "refused", reason: "cannot_wait" };

async function session(t: TestContext) {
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
      assert.ok(receipt && typeof receipt === "object");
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
      return [{ published: params[1] === false || effects.published, pending: effects.uncertain }];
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
  t.mock.method(Pool.prototype, "connect", async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q !== "string") return { rows: respond(q.text, params) };
      if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
      return { rows: [{ unsafe: false }], command: q.toUpperCase() };
    },
  }));
  const store = db.openRepositories({
    host: "local",
    port: 5432,
    database: "factory",
    password: { revealText: () => "test" },
    ready: { open: true },
    max: 1,
  });
  t.after(() => store.close());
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
  assert.ok(scope.ok);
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
  assert.equal((await start("one")).disposition, "applied");
  return {
    ctx,
    start,
    effects,
    wait: (id = "one", waitsFor: "pull_request" | "target_branch" = "pull_request") =>
      db.startDeliveryWait(ctx, { ...stage(id), waitsFor }),
    resume: (id = "one") => db.endDeliveryWait(ctx, stage(id)),
    places: () => db.readTogether(ctx, (read) => read.automaticPlaces()),
  };
}

// A published change can need days of review on a project with a single place.
test("a second ticket starts while the first waits", async (t) => {
  const { ctx, start, wait, places } = await session(t);
  assert.equal(await places(), 0);
  assert.deepEqual(await wait(), waiting);
  assert.equal(await places(), 1);
  assert.equal((await start("two")).disposition, "applied");
  assert.deepEqual((await start("three")).decline?.recovery, { variant: "ref", recoveryRef: "open_item:two" });
  assert.deepEqual((await db.readAdmission(ctx)).activeItemIds, ["one", "two"]);
});

// The relay must not receive another start of the same ticket while its workflow is alive.
test("a waiting ticket is still the running item", async (t) => {
  const { ctx, start, wait } = await session(t);
  await wait();
  assert.equal((await start("one")).resultingRef?.kind, "running_item");
  assert.equal((await db.readOpenIntake(ctx))?.itemId, "one");
  assert.equal((await db.readTogether(ctx, (read) => read.ticketsAtWork("tracker"))).get("one"), "one");
});

// A completed publication cannot settle another write whose result is still unknown.
test("an uncertain push keeps the delivery in place", async (t) => {
  const { wait, effects, places } = await session(t);
  effects.uncertain = true;
  assert.deepEqual(await wait(), refused);
  assert.equal(await places(), 0);
});

// A delivery claim alone says nothing about whether a pull request exists.
test("waiting needs a completed publication", async (t) => {
  const { wait, effects } = await session(t);
  effects.published = false;
  assert.deepEqual(await wait(), refused);
});

// A target branch can break before anything of the change was sent. What was sent must still be known first.
test("a wait for the target branch needs no publication, only settled writes", async (t) => {
  const { wait, effects, places } = await session(t);
  effects.published = false;
  effects.uncertain = true;
  assert.deepEqual(await wait("one", "target_branch"), refused);
  effects.uncertain = false;
  assert.deepEqual(await wait("one", "target_branch"), waiting);
  assert.equal(await places(), 1);
});

// An unreadable observation cannot decide whether a publication is complete.
test("missing publication evidence fails the read", async (t) => {
  const { wait, effects } = await session(t);
  effects.published = null;
  await assert.rejects(wait(), db.TransactionError);
});

// The next place must survive the gap between a departure and the next poll.
test("a request to go on keeps new starts out until withdrawn", async (t) => {
  const { start, wait, resume, places } = await session(t);
  await wait();
  await start("two");
  assert.equal(await resume(), "waiting");
  await wait("two");
  assert.equal(await places(), 0);
  assert.equal((await start("three")).disposition, "declined");
  await wait();
  assert.equal(await places(), 1);
});

// Retrying a lost answer cannot move a ticket behind a later request.
test("requests take places in first request order", async (t) => {
  const { start, wait, resume } = await session(t);
  await wait();
  await start("two");
  await wait("two");
  await start("three");
  assert.equal(await resume("two"), "waiting");
  assert.equal(await resume(), "waiting");
  assert.equal(await resume("two"), "waiting");
  await wait("three");
  assert.equal(await resume(), "waiting");
  assert.equal(await resume("two"), "granted");
  assert.equal(await resume("two"), "granted");
  assert.equal(await resume(), "waiting");
  await wait("two");
  assert.equal(await resume(), "granted");
});

// A lost grant may be retried after both times have already been cleared.
test("a current delivery outside a wait already has its place", async (t) => {
  const { resume } = await session(t);
  assert.equal(await resume(), "granted");
});
