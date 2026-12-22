import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { Pool } from "pg";
import { openRepositories, recordActivity } from "../src/index.ts";

const projectId = "10000000-0000-4000-8000-000000000001";
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
async function session(t: TestContext, respond: (sql: string, params: readonly unknown[]) => unknown[]) {
  t.mock.method(Pool.prototype, "connect", async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q === "string") {
        if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
        return { rows: [{ unsafe: false }], command: q.toUpperCase() };
      }
      if (q.text.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
      return { rows: respond(q.text, params) };
    },
  }));
  const db = openRepositories({
    host: "local",
    port: 5432,
    database: "factory",
    password: { revealText: () => "test" },
    ready: { open: true },
    max: 1,
  });
  t.after(() => db.close());
  const scope = await db.resolveScope(worker, projectId);
  assert.ok(scope.ok);
  return scope.value;
}

// A retry must compare canonical input before invoking business code, even when keys arrive in a different order.
test("a stored activity wins on replay and a changed request never runs", async (t) => {
  const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: { b: 2, a: 1 } };
  const stored = { operation: "save", input_digest: digest({ a: 1, b: 2 }).slice(7), result: { original: true } };
  const ctx = await session(t, (sql) => {
    if (sql.startsWith("insert into public.activity_results")) return [];
    if (sql.includes("from public.activity_results")) return [stored];
    throw new Error("unexpected query");
  });
  let calls = 0;
  const write = async () => ({ result: ++calls });
  assert.deepEqual(await recordActivity(ctx, request, write), stored.result);
  for (const change of [{ input: { a: 2, b: 1 } }, { operation: "other" }]) {
    await assert.rejects(recordActivity(ctx, { ...request, ...change }, write), /IDEMPOTENCY_CONFLICT/);
  }
  await assert.rejects(recordActivity({ ...ctx }, request, write), /not_found/);
  assert.equal(calls, 0);
});

// A kind may prefix another. Lock tuple order must still be independent of emission order.
test("aggregate locks are sorted and feed positions preserve emission order", async (t) => {
  const locks: unknown[][] = [];
  const feed: unknown[][] = [];
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.includes("public.lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("public.append_content")) return [{ outcome: "inserted" }];
    if (sql.includes("public.aggregate_revisions")) {
      locks.push(params.slice(1));
      return [{ revision: "7" }];
    }
    if (sql.includes("public.feed_heads")) {
      locks.push(["head", params[1]]);
      return [{ position: "12" }];
    }
    if (sql.includes("public.fact_feed")) {
      feed.push(params.slice(1, 6));
      return [];
    }
    throw new Error("unexpected query");
  });
  const labels = { untrusted: true, sensitive: false, uSources: ["source"], sSources: [] };
  const entries = ["a0", "a", "a0"].map((kind, i) => ({
    eventId: `event${i}`,
    aggregate: { kind, id: "key" },
    contexts: [{ kind, id: "key" }] as const,
    labelCursor: 0,
    labels,
    inputs: [],
    provenance: {
      provenanceId: "source",
      sourceKind: "unknown",
      producer: worker,
      parentRefs: [],
      observedAt: "2026-01-01T00:00:00.000Z",
      labels,
    },
    causation: { variant: "root" as const, correlationId: "root" },
    servingBuild: "test",
    body: { variant: "fact" as const, statement: "saved", factType: "saved", subjectId: "key", evidence: [] },
  }));
  const request = { workflowId: "wf", effectSeq: 2, operation: "save", input: {} };
  await assert.rejects(
    recordActivity(ctx, request, async () => ({
      result: 1,
      entries: entries.map((entry) => ({ ...entry, body: { ...entry.body, statement: "bad\0output" } })),
    })),
    /INVALID_NUL/,
  );
  await recordActivity(ctx, request, async () => ({
    result: 1,
    entries,
  }));
  assert.deepEqual(locks, [
    ["a", "key", 1],
    ["a0", "key", 2],
    ["head", 3],
  ]);
  assert.deepEqual(feed, [
    [10, "event0", "a0", "key", 6],
    [11, "event1", "a", "key", 7],
    [12, "event2", "a0", "key", 7],
  ]);
});

// Inputs are known before claiming. Callback data first exists after the claim and must never reach jsonb.
test("NUL in a request, result or key is named before sending the value", async (t) => {
  const sent: string[] = [];
  const ctx = await session(t, (sql) => {
    sent.push(sql);
    return sql.startsWith("insert") ? [{}] : [];
  });
  const request = { workflowId: "wf", effectSeq: 1, operation: "store", input: {} };
  await assert.rejects(
    recordActivity(ctx, { ...request, input: "a\0b" }, async () => ({ result: 1 })),
    /INVALID_NUL/,
  );
  assert.equal(sent.length, 0);
  for (const result of ["a\0b", { "\0": 1 }])
    await assert.rejects(
      recordActivity(ctx, request, async () => ({ result })),
      /INVALID_NUL/,
    );
  assert.ok(sent.every((q) => q.includes("activity_results") && !q.startsWith("update")));
});

// The result save must not silently wait for an operation the callback left behind.
test("an unfinished inbox operation aborts the activity", async (t) => {
  const ctx = await session(t, (sql) => (sql.startsWith("select") ? [] : [{}]));
  const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: {} };
  await assert.rejects(
    recordActivity(ctx, request, async (ops) => {
      void ops.consume("reader", "event");
      return { result: 1 };
    }),
    /Transaction rejected/,
  );
});

// A caller may retain the operations and hide their errors while the result is being saved.
test("an inbox call during result storage is refused and aborts the activity", async (t) => {
  let late: (() => Promise<boolean>) | undefined;
  let refusal: Promise<void> | undefined;
  const sent: string[] = [];
  const ctx = await session(t, (sql) => {
    sent.push(sql);
    if (sql.startsWith("update public.activity_results") && late)
      refusal = assert.rejects(late(), /Transaction rejected/);
    return sql.startsWith("select") ? [] : [{}];
  });
  const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: {} };
  await assert.rejects(
    recordActivity(ctx, request, async (ops) => {
      late = () => ops.consume("reader", "event");
      return { result: 1 };
    }),
    /Transaction rejected/,
  );
  assert.ok(refusal);
  await refusal;
  assert.ok(sent.every((sql) => !sql.includes("public.inbox")));
});
