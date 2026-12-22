import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { validateItemId, validateSettingsSnapshot } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { resolveTestSettings } from "@acharapakha/factory-testkit";
import { Pool } from "pg";
import {
  openRepositories,
  readItem,
  readStageOutputs,
  recordActivity,
  recordCitation,
  recordItemTransition,
  recordSettingsLayer,
  recordSnapshot,
} from "../src/index.ts";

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

const placement = {
  workflowId: "narrow",
  effectSeq: 1,
  machineId: "host",
  resolvedAt: "2026-01-01T00:00:00.000Z",
  labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
  provenanceRef: "origin",
};

// A stored array must reach jsonb as JSON, and the snapshot must contain exactly what the domain resolved.
test("settings preserve domain values and bind policy and operational hashes separately", async (t) => {
  const saved: unknown[] = [];
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("public.activity_results")) return [{}];
    if (sql.startsWith("insert into public.settings_snapshots")) saved.push(...params);
    return [];
  });
  const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
  const output = await recordSnapshot(ctx, placement, request, resolveTestSettings);
  const expected = resolveTestSettings({});
  assert.deepEqual(output.values, expected.values);
  assert.deepEqual(output.provenance, expected.provenance);
  const raw = saved.at(-1);
  assert.equal(typeof raw, "string");
  const snapshot: unknown = JSON.parse(String(raw));
  assert.ok(validateSettingsSnapshot(snapshot));
  assert.deepEqual(saved.slice(5, 8), [
    Buffer.from(snapshot.policyHash.slice(7), "hex"),
    Buffer.from(snapshot.snapshotHash.slice(7), "hex"),
    "[]",
  ]);
  assert.notEqual(snapshot.snapshotHash, snapshot.policyHash);
  await assert.rejects(
    recordSnapshot(ctx, placement, { ...request, expectedSnapshotRef: output.snapshotRef }, resolveTestSettings),
    /pins unsupported/,
  );
});

// A caller can supply a dynamic map, but only the authenticated scope can select project policy.
test("snapshot subjects cannot replace project policy or name unknown layers", async (t) => {
  const ctx = await session(t, (sql) => (sql.startsWith("select") ? [] : [{}]));
  const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
  for (const key of ["project", "user", "machine", "unknown", "constructor"]) {
    const subjects = { stage: "build", [key]: "other" };
    await assert.rejects(
      recordSnapshot(ctx, { ...placement, subjects }, request, resolveTestSettings),
      /Invalid local layer/,
    );
  }
});

// An absent narrow layer cannot suppress a project read or change the retry identity.
test("undefined selectors are omitted when reading layers", async (t) => {
  const reads: unknown[] = [];
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.settings_layers")) reads.push(params);
    return sql.startsWith("select") ? [] : [{}];
  });
  const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
  await recordSnapshot(ctx, { ...placement, subjects: { work_type: undefined } }, request, resolveTestSettings);
  assert.deepEqual(reads, [["project", ctx.projectId]]);
});

// A replay must identify the selection even when neither stage has a stored layer yet.
test("changing snapshot subjects conflicts before resolution", async (t) => {
  let stored: unknown;
  let hash: unknown;
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("from public.activity_results")) return stored ? [stored] : [];
    if (sql.startsWith("insert into public.activity_results")) hash = params[4];
    if (sql.startsWith("update public.activity_results"))
      stored = { operation: "settings.snapshot.v1", input_digest: hash, result: JSON.parse(String(params[2])) };
    return sql.startsWith("select") ? [] : [{}];
  });
  const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
  const save = (stage: string) =>
    recordSnapshot(ctx, { ...placement, subjects: { stage } }, request, resolveTestSettings);
  const original = await save("build");
  await assert.rejects(save("ship"), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(
    await recordSnapshot(
      ctx,
      { ...placement, subjects: { stage: "build", role: undefined } },
      request,
      resolveTestSettings,
    ),
    original,
  );
});

// RLS hides missing tenant predicates in ordinary reads. Inspect the commands the driver receives.
test("item reads join each relation on project and local identity", async (t) => {
  const sent: string[] = [];
  const ctx = await session(t, (sql) => {
    sent.push(sql);
    return [];
  });
  await readItem(ctx, "one");
  await readStageOutputs(ctx, "one");
  const [item, outputs] = sent;
  assert.ok(item && outputs);
  assert.match(item, /e\.project_id\s*=\s*i\.project_id/);
  assert.match(item, /l\.project_id\s*=\s*i\.project_id/);
  assert.match(outputs, /o\.project_id\s*=\s*i\.project_id/);
  assert.match(outputs, /a\.project_id\s*=\s*latest\.project_id/);
});

// A machine patch can smuggle an unrelated policy key even when its operational keys are valid.
test("policy and malformed layer values fail before claiming an activity", async (t) => {
  const ctx = await session(t, () => assert.fail("invalid layer reached the database"));
  for (const values of [
    { "machine.parallelism.max_sessions": 5, "policy.preset": "supervised" as const },
    { "machine.parallelism.max_sessions": -1 },
  ]) {
    await assert.rejects(
      recordSettingsLayer(
        ctx,
        { workflowId: "layer", effectSeq: 1 },
        { layer: "machine", subjectId: "host", values, expectedRevision: 0, effectiveFrom: "2026-01-01T00:00:00.000Z" },
      ),
      /Invalid settings layer/,
    );
  }
});

// A caller cannot turn a service into an owner by supplying an owner channel in the body.
test("only authenticated authors can append citations and exact bytes determine the text digest", async (t) => {
  const ctx = await session(t, (sql) => {
    if (sql.includes("from public.activity_results")) return [];
    if (sql.includes("lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("append_content")) return [{ outcome: "inserted" }];
    if (sql.includes("append_citation")) return [{ saved: true }];
    if (sql.includes("activity_results")) return [{}];
    throw new Error("unexpected query");
  });
  const labels = { untrusted: true, uSources: ["source"], sensitive: false, sSources: [] };
  const receivedAt = "2026-01-01T00:00:00.000Z";
  const provenance = {
    producer: worker,
    labels,
    observedAt: receivedAt,
    sourceKind: "unknown",
    provenanceId: "source",
    parentRefs: [],
  };
  const id = { workflowId: "quotes", effectSeq: 1 };
  const text = "line\r\n";
  const citation = {
    citationId: "quote",
    kind: "quoted_third_party" as const,
    channel: "cli",
    projectId,
    actor: worker,
    text,
    textDigest: digestBytes(Buffer.from(text)),
    labels,
    provenanceRef: "source",
    receivedAt,
  };
  await assert.rejects(
    recordCitation(ctx, id, { ...citation, kind: "owner_verbatim" }, provenance),
    /Invalid citation authority/,
  );
  await assert.rejects(
    recordCitation(ctx, id, { ...citation, text: "line\n" }, provenance),
    /Invalid citation evidence/,
  );
  assert.equal(await recordCitation(ctx, id, citation, provenance), "quote");
});

// Projection replay depends on both the registered transition request and the decision that accompanied it.
test("the transition fact preserves its scoped request and projection change", async (t) => {
  let stored: unknown;
  const ctx = await session(t, (sql, args) => {
    if (sql.includes("from public.activity_results") || sql.includes("from public.items_projection")) return [];
    if (sql.includes("lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("append_content")) {
      stored = (JSON.parse(String(args[0])) as { body: unknown }).body;
      return [{ outcome: "inserted" }];
    }
    if (sql.includes("aggregate_revisions")) return [{ revision: "1" }];
    if (sql.includes("feed_heads")) return [{ position: "1" }];
    if (sql.includes("activity_results")) return [{}];
    if (sql.includes("items_projection") || sql.includes("fact_feed")) return [];
    throw new Error("unexpected query");
  });
  const itemId = "one";
  assert.ok(validateItemId(itemId));
  const labels = { untrusted: true, uSources: ["source"], sensitive: false, sSources: [] };
  const observedAt = "2026-01-01T00:00:00.000Z";
  const causation = { variant: "root", correlationId: "source" } as const;
  const fact = {
    eventId: "intake",
    contexts: [{ kind: "item", id: itemId }] as const,
    labels,
    causation,
    servingBuild: "worker",
    provenance: { producer: worker, labels, observedAt, sourceKind: "unknown", provenanceId: "source", parentRefs: [] },
  };
  const request = {
    workflowId: "wi/one",
    effectSeq: 1,
    projectId: ctx.projectId,
    itemId,
    fromState: "received",
    toState: "triaging",
    causation,
  } as const;
  await assert.rejects(
    recordItemTransition(ctx, { ...request, workflowId: "wi/two" }, { expectedRevision: 0 }, fact),
    /Invalid item transition/,
  );
  // Omitting the domain rule cannot bypass the wait check.
  const sourceItemId = "parent";
  assert.ok(validateItemId(sourceItemId));
  const links = [
    { projectId: ctx.projectId, sourceItemId, targetItemId: itemId, kind: "blocks" as const, evidenceRef: "cause" },
  ];
  await assert.rejects(recordItemTransition(ctx, request, { expectedRevision: 0, links }, fact), /Missing wait rule/);
  assert.deepEqual(await recordItemTransition(ctx, request, { expectedRevision: 0 }, fact), {
    itemId,
    revision: 1,
    recordedAt: observedAt,
  });
  assert.deepEqual(stored, {
    variant: "fact",
    factType: "item.transition",
    subjectId: itemId,
    statement: '{"expectedRevision":0}',
    data: { schemaId: "urn:factory:pipeline:TransitionRecordRequest:1", value: request },
    evidence: [],
  });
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
