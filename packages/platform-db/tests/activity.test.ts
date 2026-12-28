import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { validateItemId, validateSettingsSnapshot } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  aFence,
  aLogicalTurn,
  resolveTestSettings,
  testChannelRules,
  testRunRules,
} from "@acharapakha/factory-testkit";
import { DatabaseError, Pool } from "pg";
import {
  abandonTurn,
  admitCapacitySlot,
  openRepositories,
  pollRelay,
  type RelayTargets,
  readItem,
  readStageOutputs,
  readTogether,
  reconcileTrackerUpdates,
  recordActivity,
  recordCitation,
  recordDelegationDecision,
  recordDelegationEnd,
  recordIndexedDelegation,
  recordItemTransition,
  recordSettingsLayer,
  recordSnapshot,
  recordStageFinal,
  recoverStageTurns,
  relayOnce,
  stageDelegation,
  TransactionError,
} from "../src/index.ts";

const projectId = "10000000-0000-4000-8000-000000000001";
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
async function session(
  t: TestContext,
  respond: (sql: string, params: readonly unknown[]) => unknown[],
  onCommand: (command: string) => void = () => {},
) {
  t.mock.method(Pool.prototype, "connect", async () => ({
    escapeLiteral: () => "''",
    release() {},
    getTransactionStatus: () => "I",
    async query(q: string | { text: string }, params: readonly unknown[]) {
      if (typeof q === "string") {
        onCommand(q);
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

test("a tracker queue conflict without a switch-off record fails reconciliation", async (t) => {
  const ctx = await session(t, (sql) => {
    if (sql.includes("from public.intakes i"))
      return [
        {
          intake_id: "start",
          item_id: "item-1",
          connector_id: "tracker",
          source_object_id: "issue",
          team_id: "team",
          expected: "todo",
          previous: null,
          status: null,
          unsettled_merge: false,
          desired: null,
        },
      ];
    return [];
  });
  await assert.rejects(
    reconcileTrackerUpdates(ctx, () => "started"),
    /Tracker update was not queued/,
  );
});

test("a delegation with a lone surrogate is a final refusal before storage", async (t) => {
  const ctx = await session(t, () => assert.fail("Invalid plan reached storage"));
  const request = { logicalTurn: aLogicalTurn({ projectId }), fence: aFence() };
  for (const part of [
    { objective: "Check \ud800", paths: ["src"] },
    { objective: "Check", paths: ["src/\udc00"] },
  ]) {
    const proposal = { plan: { parts: [part] }, admissionRef: "admitted" };
    await assert.rejects(stageDelegation(ctx, request, proposal, testChannelRules), {
      code: "invalid_request",
      final: true,
    });
  }
});

// A resumed writer can retry its tool call. Only the live attempt may recover the original slot.
test("a delegation follows its reserved turn across native adoption", async (t) => {
  const logicalTurn = aLogicalTurn({ projectId });
  const first = aFence();
  const fence = aFence({ generation: 2, attemptId: "next" });
  const plan = { parts: [{ objective: "Check", paths: ["src"] }] };
  const request = {
    requestIdentity: { logicalTurn, publicationSlot: 3 },
    inputDigest: digest(plan),
    proposalRef: "original",
    originatingFence: first,
    adoptedFences: [],
    state: "staged",
  };
  const current = { run_id: fence.runId, generation: "2", attempt_id: fence.attemptId };
  const ctx = await session(t, (sql) => {
    if (sql.includes("from public.run_fences"))
      return [
        {
          ...current,
          prior_attempt_id: fence.attemptId,
          reason: "new_attempt",
          terminal: false,
          run_state: { tag: "idle", runId: fence.runId },
        },
      ];
    if (sql.includes("from public.turns"))
      return [
        { ...current, reserved: true, abandon_reason: null, checkpoint: null, sealed: null, lineage: [first, fence] },
      ];
    if (sql.includes("from public.staged_messages")) return [{ request, tool: "delegate" }];
    throw new Error("Unexpected write");
  });
  const proposal = { plan, admissionRef: "admitted" };
  await assert.rejects(
    stageDelegation(ctx, { logicalTurn, fence: first }, proposal, testChannelRules),
    /attempt_superseded/,
  );
  const retry = await stageDelegation(ctx, { logicalTurn, fence }, proposal, testChannelRules);
  assert.deepEqual(retry, { ...request, adoptedFences: [fence] });
});

// A contradictory abandonment must be refused regardless of which attempt currently holds the fence.
test("only nothing presented can mark a turn as never launched", async (t) => {
  const ctx = await session(t, () => assert.fail("unexpected query"));
  const logicalTurn = aLogicalTurn({ projectId });
  const fence = aFence();
  for (const event of ["failover_fresh_session", "fresh_rehydration", "stop_or_cancel"] as const)
    await assert.rejects(abandonTurn(ctx, { logicalTurn, fence, event, notLaunched: true }, testRunRules), {
      code: "invalid_request",
    });
});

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
    if (sql.includes("aggregate_revisions")) return [{ revision: "2" }];
    if (sql.includes("feed_heads")) return [{ position: "2" }];
    if (sql.includes("activity_results")) return [{}];
    if (sql.includes("items_projection") || sql.includes("fact_feed")) return [];
    if (sql.includes("public.intakes") || sql.includes("item_manifests") || sql.includes("public.human_steps"))
      return [];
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
  // The outline keeps the fixed reason even though the last turn has no readable result.
  const failed = { ...request, effectSeq: 2, toState: "failed", reasonRef: "journal_unread" } as const;
  await recordItemTransition(ctx, failed, { expectedRevision: 0 }, { ...fact, eventId: "failed" });
  assert.partialDeepStrictEqual(stored, { factType: "item.outline", statement: "Failed. Reason: journal_unread." });
});

const wake = {
  id: "row",
  claim_id: "lease",
  attempt_count: 1,
  age: 0,
  kind: 2,
  topic: "work.ready",
  event_id: "event",
  receipt_key: null,
};
const dispatch = {
  ...wake,
  kind: 1,
  target_ref: "step",
  dedupe_key: "cancel",
  contract: "urn:factory:human-desk:HumanStepCancelledSignal:1",
  payload: { projectId, stepId: "step", reason: "owner_cancelled" },
};
/** Every query succeeds, but no stored step has settled the signal. */
const answer = (sql: string, row: object) =>
  sql.includes("with due") ? [row] : sql.includes("public.human_steps") ? [] : [{}];
const targets: RelayTargets = {
  async check() {
    return "absent";
  },
  async dispatch() {
    return "delivered";
  },
  async inspect() {
    return { state: "open" };
  },
  async publishWake() {},
};

// A hung target must see cancellation before the row can be claimed again.
test("relay timeout aborts wake, check and dispatch and prevents a late resend", async (t) => {
  let row = wake;
  const ctx = await session(t, (sql) => (sql.includes("with due") ? [row] : [{}]));
  const seen: AbortSignal[] = [];
  let sends = 0;
  const late = Promise.withResolvers<void>();
  const slow: RelayTargets = {
    async check(_, limit) {
      seen.push(limit.signal);
      await late.promise;
      return "absent";
    },
    async dispatch(_, limit) {
      sends++;
      seen.push(limit.signal);
      await late.promise;
      return "delivered";
    },
    inspect: targets.inspect,
    async publishWake(_topic, _event, signal) {
      seen.push(signal);
      await late.promise;
    },
  };
  try {
    for (row of [wake, dispatch, { ...dispatch, attempt_count: 2 }]) {
      const result = await relayOnce(ctx, slow, 25);
      assert.equal(result?.state, "pending");
      assert.equal(result.code, "uncertain");
      assert.ok(seen.at(-1)?.aborted);
    }
  } finally {
    late.resolve();
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(seen.length, 3);
  assert.equal(sends, 1);
});

// A permanent refusal and an exhausted retry window need distinct operator outcomes.
test("failed wake and expired dispatch stop polling with safe reasons", async (t) => {
  let row = wake;
  const ctx = await session(t, (sql) => answer(sql, row));
  const denied = await relayOnce(ctx, {
    ...targets,
    async publishWake() {
      throw Object.assign(new Error("private"), { nonRetryable: true });
    },
  });
  assert.equal(denied?.state, "dead");
  assert.equal(denied.code, "publication_rejected");
  row = { ...dispatch, age: 86400, attempt_count: 2 };
  let sends = 0;
  const expired = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      sends++;
      return "uncertain";
    },
  });
  assert.equal(expired?.state, "dead");
  assert.equal(expired.outcome, "retry_exhausted");
  assert.equal(expired.code, "retry_exhausted");
  assert.equal(sends, 0);
});

// The projection may already be final while the workflow still waits for handlers.
test("ended intake uses only evidence for its own row and exposes rejection on first send and retry", async (t) => {
  const row = {
    ...dispatch,
    contract: "urn:factory:pipeline:BoundIntakeSignal:1",
    ended: true,
    payload: {
      projectId,
      intakeId: "intake",
      bindingRef: "binding",
      sourceEvent: {
        connectorInstanceId: "connector",
        sourceEventId: "one",
        observedAt: "2026-01-01T00:00:00.000Z",
        provenanceRef: "prov",
      },
    },
  };
  const ctx = await session(t, (sql) => answer(sql, row));
  for (const attempt of [1, 2]) {
    row.attempt_count = attempt;
    const rejected = await relayOnce(ctx, targets);
    assert.equal(rejected?.state, "dead");
    assert.equal(rejected.outcome, "target_rejected");
    assert.equal(rejected.code, "target_rejected");
  }
  assert.equal(
    (
      await relayOnce(ctx, {
        ...targets,
        async check() {
          return "duplicate";
        },
      })
    )?.outcome,
    "duplicate",
  );
});

// A bad command must leave a final receipt in the same transaction as the failed row.
test("a failed delivery declines its receipt with the reported code", async (t) => {
  const receipt = {
    instanceId: "local",
    projectId,
    commandId: "cmd",
    principalScopeId: "owner",
    operationName: "pause",
    normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
    originalSchemaId: dispatch.contract,
    actor: { instanceId: "local", kind: "human", actorId: "actor" },
    acceptedAt: "2026-01-01T00:00:00.000Z",
    causation: { variant: "root", correlationId: "root" },
    servingBuild: "test",
  };
  let settled: readonly unknown[] | undefined;
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("with due")) return [{ ...dispatch, receipt_key: dispatch.dedupe_key, contract: "unknown" }];
    if (sql.includes("settle_receipt")) {
      settled = params;
      return [{ receipt: { ...receipt, disposition: params[1], decline: JSON.parse(String(params[2])) } }];
    }
    return [{}];
  });
  const result = await relayOnce(ctx, targets);
  assert.equal(result?.state, "dead");
  assert.deepEqual(settled, [
    dispatch.dedupe_key,
    "declined",
    JSON.stringify({ code: result.code, recovery: { variant: "none" } }),
  ]);
});

// A resolver can return a valid connection for the wrong project.
test("polling rejects a foreign bus before publishing", { timeout: 3000 }, async (t) => {
  const stop = new AbortController();
  let claimed = false;
  const ctx = await session(t, (sql, params) => {
    if (!sql.includes("with due")) return [{}];
    if (claimed || params[2] !== 2) return [];
    claimed = true;
    return [wake];
  });
  let published = false;
  const busFor = () => ({
    projectId: "other",
    async publishWake() {
      published = true;
    },
  });
  await pollRelay(ctx, { ...targets, busFor }, stop.signal, (result) => {
    stop.abort();
    assert.equal(result.state, "dead");
    assert.equal(result.code, "publication_rejected");
  });
  assert.equal(published, false);
});

// A missed wake must not stop polling. A stalled broker must not occupy a dispatch poller.
test("idle pollers resume dispatch while wakes wait and drain on abort", { timeout: 4000 }, async (t) => {
  const stop = new AbortController();
  const release = Promise.withResolvers<void>();
  let wakes = 0;
  let polls = 0;
  const ctx = await session(t, (sql, params) => {
    if (!sql.includes("with due")) return [{}];
    if (params[2] === 2) return [{ ...wake, id: String(++wakes) }];
    return ++polls === 3 ? [dispatch] : [];
  });
  const reports: string[] = [];
  const busFor = () => ({ projectId, publishWake: () => release.promise });
  const timer = setTimeout(() => {
    stop.abort();
    release.resolve();
  }, 2500);
  try {
    await pollRelay(ctx, { ...targets, busFor }, stop.signal, (result) => {
      reports.push(result.state);
      stop.abort();
      release.resolve();
    });
    assert.equal(wakes, 2);
    assert.deepEqual(reports, ["delivered", "published", "published"]);
  } finally {
    clearTimeout(timer);
    release.resolve();
  }
});

// A known refusal must not share the code of an exhausted transport failure.
test("permanent dispatch errors stop at once and uncertain lookups expire without resending", async (t) => {
  let row = dispatch;
  const ctx = await session(t, (sql) => answer(sql, row));
  const refused = await relayOnce(ctx, {
    ...targets,
    async dispatch() {
      throw Object.assign(new Error("private"), { nonRetryable: true });
    },
  });
  assert.equal(refused?.state, "dead");
  row = { ...dispatch, age: 86400, attempt_count: 3 };
  const expired = await relayOnce(ctx, {
    ...targets,
    async check() {
      throw new Error("offline");
    },
  });
  assert.equal(expired?.state, "dead");
  assert.notEqual(expired.code, refused.code);
  assert.equal(expired.outcome, "retry_exhausted");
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

const reservation = {
  project_id: projectId,
  run_id: "run-1",
  assignment_id: "assignment-1",
  logical_turn_seq: "1",
  lineage: [aFence()],
};

const cancelKey = "0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11";
type Stored = { run_id: string; unfinished?: boolean };
/** A project in which item-1 is at work and the owner's cancel of it is due. */
function lostItem(t: TestContext) {
  const state = {
    status: "running",
    step: false,
    reason: undefined as string | undefined,
    runs: [] as Stored[],
    /** What the finishing transaction finds. */
    later: undefined as Stored[] | undefined,
    moved: false,
    operation: undefined as string | undefined,
    endReason: null as string | null,
    route: [] as { stageId: string; traversalId: string }[],
    /** The row that another transaction holds. */
    locked: undefined as "run" | "item" | undefined,
    /** The run whose lock the database refuses each time. */
    refused: undefined as string | undefined,
    attempt: true,
    reserved: [] as (typeof reservation)[],
    active: false,
    canAbandon: (async () => true) as NonNullable<RelayTargets["canAbandon"]>,
    approvals: [] as string[],
    payload: {
      variant: "cancel",
      commandKey: cancelKey,
      projectId,
      itemId: "item-1",
      reasonRef: "owner_cancelled",
    } as Record<string, unknown>,
  };
  const reports: string[] = [];
  const progress = { reported: new Set<string>() };
  const report = (line: string) => reports.push(line);
  /** Fence locks and writes by transaction. */
  const transactions: string[][] = [];
  const saved: {
    item?: readonly unknown[];
    receipt?: string;
    detail?: unknown;
    ended: unknown[];
    fence?: readonly unknown[];
    fact?: string;
  } = { ended: [] };
  const facts: {
    id: string;
    inputs: unknown;
    provenance: { parentRefs: string[] };
    body: { factType: string; statement: string };
  }[] = [];
  const busy = () => Object.assign(new DatabaseError("busy"), { code: "55P03" });
  const reads = { runs: 0, item: 0 };
  const wrote = (name: string) => transactions.at(-1)?.push(name);
  const ctx = session(
    t,
    (sql, params) => {
      if (sql.includes("with due"))
        return [
          {
            ...dispatch,
            target_ref: "item-1",
            dedupe_key: cancelKey,
            receipt_key: cancelKey,
            contract: "urn:factory:pipeline:OwnerCommand:1",
            payload: state.payload,
            preconditions: { reason: state.reason },
          },
        ];
      if (sql.includes("from public.human_steps")) return state.step ? [{ step_id: "waiting" }] : [];
      if (sql.includes("for no key update")) {
        if (state.locked === "item") throw busy();
        return [{}];
      }
      if (sql.includes("for update nowait")) {
        if (state.locked === "run") throw busy();
        if (state.refused === params[0]) throw Object.assign(new DatabaseError("refused"), { code: "23514" });
        wrote(`lock ${params[0]}`);
        return [
          {
            run_id: params[0],
            generation: "2",
            attempt_id: state.attempt ? "attempt-1" : null,
            prior_attempt_id: "attempt-1",
            reason: state.attempt ? "new_attempt" : "stop",
            terminal: false,
            run_state: { tag: "idle", runId: params[0] },
          },
        ];
      }
      if (sql.includes("as needs_host"))
        return state.active
          ? [{ item_id: "item-1", traversal_id: "trv-1", status: state.status, revision: "3", needs_host: true }]
          : [];
      if (sql.includes("update public.stage_turns set active=false")) {
        state.active = false;
        wrote("release");
      }
      if (sql.includes("from public.turns t")) {
        const ids = params[0];
        if (Array.isArray(ids)) return state.reserved.filter((r) => ids.includes(r.run_id));
        return state.active ? [] : state.reserved.filter((r) => r.run_id > String(ids));
      }
      if (sql.includes("update public.turns")) {
        wrote(`abandon ${params[0]}`);
        state.reserved = state.reserved.filter((r) => r.run_id !== params[0]);
      }
      if (sql.includes("advance_fence")) {
        saved.fence = params;
        return [{ generation: "3" }];
      }
      if (sql.includes("from public.run_fences f left join public.runs")) {
        const runs = (++reads.runs > 1 && state.later) || state.runs;
        const named = Array.isArray(params[1]) ? params[1].filter((id) => !runs.some((r) => r.run_id === id)) : [];
        const unknown = named.map((run_id) => ({ run_id, unfinished: false }));
        return [...runs, ...unknown].map((r) => ({ unfinished: true, ...r }));
      }
      if (sql.includes("as unsettled")) return state.operation ? [{ unsettled: state.operation }] : [];
      if (sql.includes("state in ('pending','approved')"))
        return state.approvals.map((approval_id) => ({ approval_id }));
      if (sql.includes("select status,depth"))
        return [
          {
            status: state.status,
            depth: 0,
            work_type: "task",
            cohort: { variant: "stable" },
            manifest_id: "manifest",
            route: state.route,
            revision: ++reads.item > 1 && state.moved ? "4" : "3",
            fact_ref: "fact",
            edges: [],
            links: [],
            end_reason: state.endReason,
            ci_wait_until: null,
          },
        ];
      if (sql.includes("with held")) {
        wrote("delivery");
        return [{}];
      }
      if (sql.includes("settle_receipt")) {
        wrote("receipt");
        saved.receipt = String(params[1]);
        saved.detail = JSON.parse(String(params[2]));
        return [
          {
            receipt: {
              instanceId: "local",
              projectId,
              commandId: "cmd",
              principalScopeId: "owner",
              operationName: "CancelWork",
              normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
              originalSchemaId: "urn:factory:pipeline:CancelWork:1",
              actor: { instanceId: "local", kind: "human", actorId: "actor" },
              acceptedAt: "2026-01-01T00:00:00.000Z",
              causation: { variant: "root", correlationId: "root" },
              servingBuild: "test",
              disposition: params[1],
              ...(params[1] === "applied"
                ? { resultingRef: JSON.parse(String(params[2])) }
                : { decline: JSON.parse(String(params[2])) }),
            },
          },
        ];
      }
      if (sql.includes("insert into public.items_projection")) {
        wrote("item");
        saved.item = params;
        return [];
      }
      if (sql.includes("set run_state")) {
        wrote("run");
        saved.ended.push(params[0], JSON.parse(String(params[1])).tag);
        return [{ run_id: params[0], revision: "4", recorded: new Date(0) }];
      }
      if (sql.includes("lock_labels")) return [{ cursor_id: "0" }];
      if (sql.includes("append_content")) {
        wrote("fact");
        saved.fact = String(params[0]);
        facts.push(
          JSON.parse(String(params[0])) as {
            id: string;
            inputs: unknown;
            provenance: { parentRefs: string[] };
            body: { factType: string; statement: string };
          },
        );
        return [{ outcome: "inserted" }];
      }
      if (sql.includes("aggregate_revisions")) return [{ revision: "4" }];
      if (sql.includes("feed_heads")) return [{ position: "9" }];
      return [];
    },
    (command) => {
      if (command.startsWith("begin")) transactions.push([]);
    },
  );
  /** Answers by workflow: `item-1` or a run. An unnamed one can't be asked about. */
  type Presence = Awaited<ReturnType<RelayTargets["inspect"]>>;
  const relay = async (presence: Record<string, Presence>, answer: "target_not_found" | "target_rejected") =>
    relayOnce(await ctx, {
      ...targets,
      dispatch: async () => answer,
      canAbandon: state.canAbandon,
      turnReports: { ...progress, report },
      async inspect(target) {
        const found =
          presence[target.kind === "run" ? target.runId : target.kind === "human_step" ? target.stepId : target.itemId];
        if (!found) throw new Error("offline");
        return found;
      },
    });
  const sweep = async (
    inspect: Parameters<typeof recoverStageTurns>[1]["inspect"],
    clean: Parameters<typeof recoverStageTurns>[1]["clean"] = async () => true,
  ) =>
    recoverStageTurns(await ctx, {
      signal: new AbortController().signal,
      inspect,
      progress,
      canAbandon: state.canAbandon,
      clean,
      report,
      probe: async () => assert.fail(),
    });
  return { state, saved, facts, transactions, relay, sweep, reports };
}
const closed = (...runs: string[]) => ({ state: "closed", runs }) as const;

// Why: without a workflow nobody else can store the end, and one open item keeps every other out of the project.
test("a cancel ends an item whose workflow is closed, together with its receipt", async (t) => {
  const { state, saved, facts, transactions, relay } = lostItem(t);
  state.runs = [{ run_id: "run-1" }];
  state.route = [{ stageId: "implement", traversalId: "trv-1" }];
  const result = await relay({ "item-1": closed("run-1"), "run-1": closed() }, "target_not_found");
  assert.equal(result?.state, "delivered");
  assert.deepEqual([saved.item?.[3], saved.item?.[10], saved.receipt], ["failed", "workflow_gone", "applied"]);
  // The stored end of the run gives its slot to the next item.
  assert.deepEqual(saved.ended, ["run-1", "cancelled"]);
  // A turn that comes late finds no live attempt.
  assert.deepEqual(saved.fence, ["run-1", 2, null, "stop", false]);
  assert.deepEqual(
    transactions.filter((writes) => writes.includes("item")).map((writes) => writes.toSorted()),
    [["abandon run-1", "delivery", "fact", "fact", "item", "lock run-1", "receipt", "run"]],
  );
  const [transition, outline] = facts;
  assert.ok(transition && outline);
  assert.equal(transition.body.factType, "item.transition");
  assert.equal(transition.body.statement, '{"endedWithoutWorkflow":true,"cancelledRuns":["run-1"]}');
  assert.equal(outline.body.factType, "item.outline");
  assert.equal(outline.body.statement, "Failed. Stage: implement. Reason: workflow_gone.");
  assert.deepEqual(outline.inputs, [{ kind: "ledger", id: transition.id }]);
  assert.deepEqual(outline.provenance.parentRefs, [transition.id]);
});

// A later sweep cannot prove closure if the missing history never returns.
test("accepting missing run history gives back the turn of the run being cancelled", async (t) => {
  const { state, saved, transactions, relay } = lostItem(t);
  state.runs = [{ run_id: "run-1" }];
  state.reserved = [reservation];
  state.reason = "End item-1 even though its workflows may still run and publish";
  state.payload.expectedRevision = "3";
  const result = await relay({ "item-1": closed(), "run-1": { state: "missing" } }, "target_not_found");
  assert.equal(result?.state, "delivered");
  assert.deepEqual(saved.ended, ["run-1", "cancelled"]);
  assert.ok(transactions.find((writes) => writes.includes("receipt"))?.includes("abandon run-1"));
});

// A host journal must never block the stop or leave a reservation behind.
test("cancelling an unfinished run gives back its turn without asking the host", async (t) => {
  const { state, transactions, relay } = lostItem(t);
  state.runs = [{ run_id: "run-1" }];
  state.reserved = [reservation];
  const check = t.mock.fn(async () => false);
  state.canAbandon = check;
  const result = await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found");
  assert.equal(result?.state, "delivered");
  assert.equal(check.mock.callCount(), 0);
  assert.ok(transactions.find((writes) => writes.includes("run"))?.includes("abandon run-1"));
});

// A missing history accepted by the owner still says nothing about the run's last turn.
test("a lost item's cancel gives back only a confirmed child's turn without cancelling the child again", async (t) => {
  for (const known of [true, false]) {
    const { state, saved, transactions, relay, facts } = lostItem(t);
    state.runs = [{ run_id: "run-1", unfinished: false }];
    state.reserved = [reservation];
    state.reason = "End item-1 even though its workflows may still run and publish";
    state.payload.expectedRevision = "3";
    const run = known ? closed() : { state: "missing" as const };
    assert.equal((await relay({ "item-1": closed(), "run-1": run }, "target_not_found"))?.state, "delivered");
    assert.deepEqual(saved.ended, []);
    assert.deepEqual(JSON.parse(facts[0]?.body.statement ?? "{}").cancelledRuns, []);
    const end = transactions.find((writes) => writes.includes("receipt"));
    assert.deepEqual(
      end?.filter((s) => s.endsWith("run-1")),
      known ? ["lock run-1", "abandon run-1"] : [],
    );
    assert.deepEqual(state.reserved, known ? [] : [reservation]);
  }
});

const second = {
  ...reservation,
  run_id: "run-2",
  assignment_id: "assignment-2",
  lineage: [aFence({ runId: "run-2" })],
};

// One unreadable journal keeps only its own reservation. The sweep can encounter it again after release.
for (const path of ["relay", "sweep"])
  test(`an unreadable journal lets the ${path} finish the item and inspect the next run`, async (t) => {
    const { state, saved, transactions, relay, sweep, reports } = lostItem(t);
    state.reserved = [reservation, second];
    state.runs = state.reserved.map(({ run_id }) => ({ run_id, unfinished: false }));
    state.canAbandon = async (turn) => {
      if (turn.assignmentId === reservation.assignment_id) throw new Error("journal_invalid");
      return true;
    };
    if (path === "relay") {
      const result = await relay({ "item-1": closed(), "run-1": closed(), "run-2": closed() }, "target_not_found");
      assert.equal(result?.state, "delivered");
      assert.equal(saved.item?.[3], "failed");
    } else {
      state.status = "failed";
      state.active = true;
      await sweep(async () => closed());
      assert.equal(state.active, false);
      assert.ok(transactions.flat().indexOf("abandon run-2") < transactions.flat().indexOf("release"));
    }
    assert.deepEqual(state.reserved, [reservation]);
    assert.deepEqual(
      transactions.filter((tx) => tx.includes("abandon run-2")).map((tx) => tx.filter((s) => s.endsWith("run-2"))),
      [["lock run-2", "abandon run-2"]],
    );
    assert.match(reports[0] ?? "", /run-1.*unreadable journal/);
    await sweep(async () => closed());
    assert.equal(reports.length, 1);
  });

test("stage recovery checks cleanup for every inspected run, including those already ended", async (t) => {
  const { state, sweep } = lostItem(t);
  state.status = "failed";
  state.active = true;
  state.runs = [{ run_id: "run-1", unfinished: false }];
  const checked: (readonly string[])[] = [];
  await sweep(
    async (target) => (target.kind === "work_item" ? closed("run-2") : closed()),
    async (ids) => {
      checked.push(ids);
      return false;
    },
  );
  assert.deepEqual(checked, [["run-1", "run-2"]]);
  assert.ok(state.active);
});

// Only a host failure may be treated as a blocked reservation.
test("recovery propagates cancellation and storage loss during a turn check", async (t) => {
  for (const error of [new DOMException("cancelled", "AbortError"), new TransactionError("unavailable")]) {
    const { state, sweep, reports } = lostItem(t);
    state.reserved = [reservation];
    state.canAbandon = async () => {
      throw error;
    };
    await assert.rejects(
      sweep(async () => closed()),
      error,
    );
    assert.deepEqual(reports, []);
    assert.deepEqual(state.reserved, [reservation]);
  }
});

// A state that the database never accepts would otherwise keep every later run waiting.
test("a run that the database refuses doesn't hold up the next one", async (t) => {
  const { state, sweep, reports } = lostItem(t);
  state.reserved = [reservation, second];
  state.refused = "run-1";
  await sweep(async () => closed());
  assert.deepEqual(state.reserved, [reservation]);
  assert.deepEqual(reports, ["Turn inspection failed for run-1. Will retry."]);
});

// A stage can be released before its run gives back the turn. Only a closed workflow and a checked host suffice.
test("a leftover turn waits for workflow closure and the host journal, then takes the run lock", async (t) => {
  const { state, transactions, sweep, reports } = lostItem(t);
  state.reserved = [reservation];
  await sweep(async () => ({ state: "open" }));
  for (const status of ["missing", "incomplete"] as const) {
    for (let i = 0; i < 2; i++) await sweep(async () => ({ state: status, runs: [] }));
    assert.equal(reports.length, 1);
    assert.match(reports.pop() ?? "", new RegExp(`run-1.*${status}.*ending the item`, "i"));
  }
  await sweep(async () => {
    throw new Error("offline");
  });
  reports.length = 0;
  state.canAbandon = async () => false;
  await sweep(async () => closed());
  await sweep(async () => closed());
  assert.equal(reports.length, 1);
  assert.match(reports[0] ?? "", /run-1.*host cleanup.*sealed/);
  assert.deepEqual(transactions.flat(), []);
  state.canAbandon = async (turn, lineage) => turn.assignmentId === "assignment-1" && lineage[0]?.runId === "run-1";
  await sweep(async (target) => (target.kind === "run" && target.runId === "run-1" ? closed() : { state: "open" }));
  assert.deepEqual(
    transactions.filter((tx) => tx.length),
    [["lock run-1", "abandon run-1"]],
  );
});

// A slow or unreachable server must not delay the next stage sweep for a whole page.
for (const stop of ["deadline", "offline"])
  test(`the leftover pass stops at the first ${stop} and resumes at the next run`, async (t) => {
    const { state, sweep } = lostItem(t);
    state.reserved = [reservation, second, { ...second, run_id: "run-3", lineage: [aFence({ runId: "run-3" })] }];
    let now = 1000;
    t.mock.method(Date, "now", () => now);
    const seen: string[] = [];
    const deadlines: number[] = [];
    await sweep(async (target, deadline) => {
      if (target.kind !== "run") assert.fail();
      seen.push(target.runId);
      deadlines.push(deadline);
      if (stop === "offline" && target.runId === "run-2") throw new Error("offline");
      now += 15_000;
      return { state: "open" };
    });
    assert.deepEqual(seen, ["run-1", "run-2"]);
    assert.deepEqual(deadlines, [31_000, 31_000]);
    await sweep(async (target) => {
      if (target.kind !== "run") assert.fail();
      seen.push(target.runId);
      return { state: "open" };
    });
    assert.deepEqual(seen, ["run-1", "run-2", "run-3"]);
  });

// A full page of blocked runs must not hide another run indefinitely.
test("a full sweep reports its limit, continues after the last run and wraps around", async (t) => {
  const page = Array.from({ length: 16 }, (_, i) => {
    const runId = `run-${10 + i}`;
    return { ...reservation, run_id: runId, lineage: [aFence({ runId })] };
  });
  const starts: unknown[] = [];
  const ctx = await session(t, (sql, [after]) => {
    if (!sql.includes("from public.turns t")) return [];
    starts.push(after);
    return after === "" ? page : [];
  });
  const progress = { reported: new Set<string>() };
  const reports: string[] = [];
  for (let i = 0; i < 3; i++)
    await recoverStageTurns(ctx, {
      progress,
      signal: new AbortController().signal,
      inspect: async () => ({ state: "open" }),
      canAbandon: async () => assert.fail(),
      clean: async () => true,
      report: (line) => reports.push(line),
      probe: async () => assert.fail(),
    });
  assert.deepEqual(starts, ["", "run-25", ""]);
  assert.equal(reports.length, 1);
  assert.match(reports[0] ?? "", /limit of 16/);
});

// Why: a change that may be merged must not look like work that was thrown away.
test("the end of a lost item names the operation that was sent and never settled", async (t) => {
  const { state, saved, facts, relay } = lostItem(t);
  state.operation = `sha256:${"cd".repeat(32)}`;
  await relay({ "item-1": closed() }, "target_not_found");
  assert.equal(saved.item?.[10], `workflow_gone_while_shipping:${state.operation}`);
  assert.equal(facts[1]?.body.statement, "Failed. Reason: workflow_gone_while_shipping.");
});

// Why: a delivered item was merged, so its lost workflow must not turn it into a failure.
test("a delivered item whose workflow is gone closes and keeps its reason", async (t) => {
  const { state, saved, facts, relay } = lostItem(t);
  state.status = "delivered";
  state.endReason = "merged_by_owner";
  await relay({ "item-1": closed() }, "target_not_found");
  assert.deepEqual([saved.item?.[3], saved.item?.[10]], ["closed", "merged_by_owner"]);
  assert.deepEqual(
    facts.map((f) => f.body.factType),
    ["item.transition"],
  );
});

test("a delivered item stays delivered but reports an unproven end", async (t) => {
  const { state, saved, relay } = lostItem(t);
  state.status = "delivered";
  state.endReason = "merged_by_owner";
  state.reason = "End item-1 even though its workflows may still run and publish";
  state.payload.expectedRevision = "3";
  await relay({ "item-1": { state: "missing" } }, "target_not_found");
  assert.deepEqual([saved.item?.[3], saved.item?.[10]], ["closed", "workflow_end_unproven"]);
});

// Why: a run without a live attempt has nothing to fence off, and its end must still be stored.
test("a run that was already stopped ends without another bump", async (t) => {
  const { state, saved, relay } = lostItem(t);
  state.runs = [{ run_id: "run-1" }];
  state.attempt = false;
  assert.equal((await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found"))?.state, "delivered");
  assert.deepEqual([saved.fence, saved.ended], [undefined, ["run-1", "cancelled"]]);
});

// Why: the owner decided on what they saw. That check must not vanish together with the workflow.
test("a cancel for another revision of a lost item is declined", async (t) => {
  for (const [expectedRevision, receipt] of [
    ["2", "declined"],
    ["3", "applied"],
  ] as const) {
    const { state, saved, relay } = lostItem(t);
    state.payload.expectedRevision = expectedRevision;
    await relay({ "item-1": closed() }, "target_not_found");
    assert.equal(saved.receipt, receipt);
    if (receipt === "applied") continue;
    assert.equal(saved.item, undefined);
    assert.deepEqual(saved.detail, { code: "stale_revision", recovery: { variant: "none" } });
  }
});

// Why: waiting for a writer that waits for this one is a deadlock, and a relay that fails keeps its claim for a minute.
test("a cancel is tried again soon when a writer holds the lost item or its run", async (t) => {
  for (const locked of ["run", "item"] as const) {
    const { state, saved, relay } = lostItem(t);
    state.runs = [{ run_id: "run-1" }];
    state.locked = locked;
    const result = await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found");
    assert.deepEqual([result?.state, result?.code, saved], ["pending", "uncertain", { ended: [] }], locked);
  }
});

// Why: ending an item that still works would let two items change the project at once.
test("an item stays open while its end or the end of one of its runs is not confirmed", async (t) => {
  const open = { state: "open" } as const;
  for (const [name, presence, change] of [
    ["the server can't be asked", {}, {}],
    ["the item works", { "item-1": open }, {}],
    ["the admission child works", { "item-1": closed(), waiting: open }, { step: true }],
    ["a stored run works", { "item-1": closed(), "run-1": open }, { runs: [{ run_id: "run-1" }] }],
    ["a run that is in no table works", { "item-1": closed("run-1"), "run-1": open }, {}],
    [
      "a run that stored its end still tears down",
      { "item-1": closed("run-1"), "run-1": open },
      { runs: [{ run_id: "run-1", unfinished: false }] },
    ],
    ["a run can't be asked about", { "item-1": closed("run-1") }, {}],
    ["its workflow stored something meanwhile", { "item-1": closed() }, { moved: true }],
    ["a run began meanwhile", { "item-1": closed() }, { later: [{ run_id: "run-2" }] }],
  ] as const) {
    const { state, saved, relay } = lostItem(t);
    Object.assign(state, change);
    const result = await relay(presence, "target_not_found");
    assert.deepEqual([result?.state, result?.code, saved], ["pending", "uncertain", { ended: [] }], name);
  }
});

// A missing predecessor may hide a run that did not record anything. The retained runs still count.
test("an owner can accept missing history but cannot override an open run", async (t) => {
  const item = { state: "incomplete", runs: ["run-1"] } as const;
  const { state, saved, relay, facts } = lostItem(t);
  state.reason = "End item-1 even though its workflows may still run and publish";
  state.operation = "op-1";
  const ask = (run: Awaited<ReturnType<RelayTargets["inspect"]>>) =>
    relay({ "item-1": item, "run-1": run }, "target_not_found");
  assert.equal((await ask(closed()))?.outcome, "workflow_missing");
  state.payload.expectedRevision = "3";
  assert.equal((await relay({ "item-1": { state: "open" } }, "target_not_found"))?.state, "pending");
  assert.equal((await ask({ state: "open" }))?.state, "pending");
  assert.equal(saved.item, undefined);
  assert.equal((await ask(closed()))?.state, "delivered");
  assert.equal(saved.item?.[10], "workflow_end_unproven:op-1");
  assert.equal(JSON.parse(facts[0]?.body.statement ?? "{}").workflowEndUnproven, true);
  assert.equal(facts[1]?.body.statement, "Failed. Reason: workflow_end_unproven.");
});

// Why: only the owner's cancel of the whole item may end it, and only when the workflow is gone.
test("another refusal or another command ends no item", async (t) => {
  const gone = { "item-1": closed() };
  for (const [change, answer] of [
    [{}, "target_rejected"],
    [{ variant: "pause", reasonRef: undefined }, "target_not_found"],
    [{ runId: "run-1" }, "target_not_found"],
  ] as const) {
    const { state, saved, relay } = lostItem(t);
    state.payload = JSON.parse(JSON.stringify({ ...state.payload, ...change }));
    assert.equal((await relay(gone, answer))?.state, "dead");
    assert.deepEqual([saved.item, saved.receipt], [undefined, "declined"]);
  }
  const ended = lostItem(t);
  ended.state.status = "failed";
  await ended.relay(gone, "target_not_found");
  assert.deepEqual([ended.saved.item, ended.saved.receipt], [undefined, "declined"]);
});

const indexed = {
  mode: "indexed",
  width: 2,
  decision: { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 },
} as const;

async function delegationRows(t: TestContext) {
  const identity = { logicalTurn: aLogicalTurn({ projectId }), publicationSlot: 1 };
  const writer = aFence();
  const head = { headRevision: "base" };
  const plan = {
    parts: [
      { objective: "First", paths: ["one"] },
      { objective: "Second", paths: ["two"] },
      { objective: "Third", paths: ["three"], dependsOn: [1] },
      { objective: "Fourth", paths: ["four"], dependsOn: [2] },
    ],
  };
  const origin = { identity, runId: writer.runId, inputDigest: digest(plan) };
  const rows = new Map<number, unknown>();
  const published = {
    request: {
      requestIdentity: identity,
      inputDigest: origin.inputDigest,
      proposalRef: "proposal",
      originatingFence: writer,
      adoptedFences: [],
      state: "posted",
      dispositionRef: "checkpoint",
    },
    plan,
    head,
    labels: placement.labels,
    phase: "completed",
    replaced: false,
    run_id: writer.runId,
    item_id: "item-1",
    traversal_id: "visit",
  };
  const helper = {
    item_id: published.item_id,
    run_id: "helper-0",
    assignment_id: `helper-${writer.runId}-0`,
    head_revision: "change",
    phase: "completed",
    provider: "local",
    delegates: false,
    startHead: "base",
  };
  const pass = { current: true, final: false, locks: 0 };
  const ctx = await session(t, (sql, params) => {
    if (sql.includes("published_delegation")) {
      if (params[0] === writer.runId || helper.delegates) return [published];
      if (params[0] === "earlier")
        return [
          {
            ...published,
            run_id: "earlier",
            request: { ...published.request, requestIdentity: { ...identity, publicationSlot: 2 } },
          },
        ];
      return [];
    }
    if (sql.includes("join public.delegation_steps")) return [{ run_id: "earlier" }, { run_id: writer.runId }];
    if (sql.includes("public.run_began_at")) return [helper];
    if (sql.includes("as start_head")) return [{ report: digest("report"), start_head: helper.startHead }];
    if (sql.includes("as result from public.turns")) return [{ result: "journal" }];
    if (sql.includes("lock_labels")) {
      pass.locks++;
      return [{ cursor_id: "0" }];
    }
    if (sql.includes("from public.items_projection")) return pass.current ? [{}] : [];
    if (sql.includes("from public.stage_finals"))
      return pass.final ? [{ run_id: "closing", head_revision: "change", journal_id: "journal" }] : [];
    if (sql.includes("from public.delegation_steps")) {
      if (params[3] === 2) return [{ position: 0, body: { ...indexed, decision: { reason: "disabled" } } }];
      return [...rows].sort(([a], [b]) => a - b).map(([position, body]) => ({ position, body }));
    }
    if (sql.includes("insert into public.delegation_steps")) {
      const position = Number(params[4]);
      assert.ok(!rows.has(position));
      rows.set(position, JSON.parse(String(params[5])));
      return [{}];
    }
    return [];
  });
  const read = () => readTogether(ctx, (r) => r.delegation(origin.runId));
  const write = (event: Parameters<typeof recordIndexedDelegation>[2]) => recordIndexedDelegation(ctx, origin, event);
  const pin = (index: number) => ({ index, runId: aFence({ runId: `helper-${index}` }).runId, head });
  return { ctx, origin, published, pass, helper, rows, read, write, pin };
}

// Losing the reply after a high index failed must leave earlier work pinned and the skip chain repairable.
test("indexed delegation keeps gaps, pins, and the order of real ends across retries", async (t) => {
  const { read, write, pin } = await delegationRows(t);
  await write(indexed);
  await write(pin(0));
  await write(pin(1));
  const failed = { outcome: "failed" } as const;
  const finish = { index: 1, runId: pin(1).runId, end: failed };
  await write(finish);
  const saved = await read();
  assert.deepEqual(saved?.ends, []);
  assert.deepEqual(saved?.indexed?.ends, [null, failed, null, null]);
  assert.deepEqual(saved?.indexed?.pins[0], { runId: pin(0).runId, head: pin(0).head });
  assert.equal(saved?.indexed?.complete, false);
  await write(finish);
  const skipped = { outcome: "skipped" } as const;
  await write({ index: 2, end: skipped });
  await write(finish);
  await write({ index: 2, end: skipped });
  await write({ index: 3, end: skipped });
  assert.equal((await read())?.indexed?.complete, false);
  await write({ index: 0, runId: pin(0).runId, end: failed });
  const full = await read();
  assert.deepEqual(full?.indexed?.order, [1, 0]);
  assert.deepEqual(full?.ends, [failed, failed, skipped, skipped]);
  assert.equal(full?.indexed?.complete, true);
});

for (const accepted of [true, false])
  test(`the first indexed admission wins when accepted is ${accepted}`, async (t) => {
    const { read, write } = await delegationRows(t);
    const refusal = { ...indexed, width: 1, decision: { reason: "disabled" } } as const;
    const first = accepted ? indexed : refusal;
    await write(first);
    await write({ ...first, width: accepted ? 1 : 2 });
    await write(accepted ? refusal : indexed);
    const saved = await read();
    assert.equal(saved?.indexed?.width, first.width);
    assert.deepEqual(saved?.decision, first.decision);
  });

// Concurrent starts must not spend the same place or replace a run or its checkout.
test("indexed delegation fences stale writes, wrong runs, decisions and starts", async (t) => {
  const { ctx, origin, published, write, pin } = await delegationRows(t);
  const failed = { outcome: "failed" } as const;
  await assert.rejects(write({ ...indexed, width: 0 }), /invalid_request/);
  const one = { ...indexed, width: 1 };
  await write(one);
  await write(one);
  await write(indexed);
  await assert.rejects(recordDelegationDecision(ctx, origin, one.decision), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(recordDelegationEnd(ctx, origin, 0, failed), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(write(pin(2)), /invalid_request/);
  await assert.rejects(write(pin(4)), /invalid_request/);
  await assert.rejects(write({ index: 2, end: { outcome: "skipped" } }), /invalid_request/);
  await write(pin(0));
  await write(pin(0));
  await assert.rejects(write({ ...pin(0), head: { headRevision: "other" } }), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(write(pin(1)), /invalid_request/);
  await assert.rejects(write({ index: 0, runId: pin(1).runId, end: failed }), /IDEMPOTENCY_CONFLICT/);
  const finish = { index: 0, runId: pin(0).runId, end: failed };
  await write(finish);
  await assert.rejects(write({ ...finish, end: { outcome: "time_up" } }), /IDEMPOTENCY_CONFLICT/);
  published.replaced = true;
  await write(finish);
  await assert.rejects(write(pin(1)), /stale_revision/);
});

// Older histories address ends by prefix. A corrupt gap cannot silently renumber a helper.
test("ordered delegation preserves its shape and rejects misplaced end rows", async (t) => {
  const { rows, read, write } = await delegationRows(t);
  rows.set(0, indexed.decision);
  rows.set(1, { outcome: "failed" });
  const saved = await read();
  assert.ok(saved && !("indexed" in saved));
  assert.deepEqual(saved.ends, [{ outcome: "failed" }]);
  rows.set(3, { outcome: "skipped" });
  await assert.rejects(read(), /Invalid delegation progress/);
  rows.delete(3);
  await assert.rejects(write(indexed), /IDEMPOTENCY_CONFLICT/);
});

// Sealing a contribution must never move the original base for an unrelated part.
test("indexed delegation checks sealed evidence and keeps independent starts on the writer", async (t) => {
  const { write, pin, helper, read } = await delegationRows(t);
  await write(indexed);
  await write(pin(0));
  const head = { headRevision: "change", journalId: "journal" };
  const end = { outcome: "done", reportRef: digest("report"), head } as const;
  const finish = { index: 0, runId: pin(0).runId, end };
  const original = { ...helper };
  for (const change of [
    { provider: "other" },
    { assignment_id: "other" },
    { phase: "running" },
    { delegates: true },
    { head_revision: "other" },
    { startHead: "other" },
  ]) {
    Object.assign(helper, change);
    await assert.rejects(write(finish), /Unverified helper result/, JSON.stringify(change));
    Object.assign(helper, original);
  }
  await assert.rejects(write({ ...finish, end: { ...end, reportRef: digest("other") } }), /invalid_request/);
  await assert.rejects(write({ ...finish, end: { ...end, head: { ...head, journalId: "other" } } }), /invalid_request/);
  await write(finish);
  assert.deepEqual((await read())?.indexed?.ends[0], end);
  await assert.rejects(write({ ...pin(1), head }), /invalid_request/);
  await write(pin(1));
  assert.deepEqual((await read())?.indexed?.pins[1]?.head, pin(0).head);
});

// Each reason alone must fence a fresh admission. A retry of an existing decision remains safe.
test("indexed admission locks labels and requires a completed writer on the current open pass", async (t) => {
  const { write, published, pass } = await delegationRows(t);
  for (const [target, change] of [
    [published, { phase: "running" }],
    [published, { replaced: true }],
    [pass, { current: false }],
    [pass, { final: true }],
  ] as const) {
    const saved = { ...target };
    Object.assign(target, change);
    await assert.rejects(write(indexed), /stale_revision/, JSON.stringify(change));
    Object.assign(target, saved);
  }
  pass.locks = 0;
  await write(indexed);
  assert.equal(pass.locks, 1);
  pass.current = false;
  await write(indexed);
});

// The earlier writer declined. Only the second round can prevent reaching the change check.
test("the final checks every indexed writer except one whose runtime was replaced", async (t) => {
  const { ctx, published, write, pass, pin } = await delegationRows(t);
  await write(indexed);
  const itemId = published.item_id;
  assert.ok(validateItemId(itemId));
  const close = () =>
    recordStageFinal(
      ctx,
      {
        itemId,
        traversalId: published.traversal_id,
        runId: aFence({ runId: "closing" }).runId,
        headRevision: "change",
        journalId: "journal",
      },
      testChannelRules,
    );
  await assert.rejects(close(), /Incomplete indexed delegation/);
  for (const index of [0, 1]) {
    await write(pin(index));
    await write({ index, runId: pin(index).runId, end: { outcome: "failed" } });
  }
  for (const index of [2, 3]) await write({ index, end: { outcome: "skipped" } });
  await write({ compositionRefusal: "overlap", target: "closing" });
  await assert.rejects(close(), /Incomplete indexed delegation/);
  published.replaced = true;
  await assert.rejects(close(), /No completed change/);
  pass.current = false;
  await assert.rejects(close(), /stale_revision/);
});

test("indexed writes check the entire origin even on replay and never share runs", async (t) => {
  const { ctx, origin, write, pin } = await delegationRows(t);
  await write(indexed);
  const identity = { ...origin.identity, publicationSlot: 2 };
  for (const change of [{ identity }, { inputDigest: digest("other") }])
    await assert.rejects(recordIndexedDelegation(ctx, { ...origin, ...change }, indexed), /IDEMPOTENCY_CONFLICT/);
  const foreign = { ...origin.identity, logicalTurn: aLogicalTurn({ projectId: "other" }) };
  await assert.rejects(recordIndexedDelegation(ctx, { ...origin, identity: foreign }, indexed), /invalid_request/);
  await write(pin(0));
  for (const runId of [origin.runId, pin(0).runId])
    await assert.rejects(write({ ...pin(1), runId }), /Unexpected start/);
});

test("indexed reads refuse corrupt positions, missing pins and broken completion order", async (t) => {
  const { rows, read, pin } = await delegationRows(t);
  const end = (sequence: number) => ({ sequence, end: { outcome: "failed" } });
  type Row = [number, unknown];
  const start = (index: number): Row => [-index - 1, { runId: pin(index).runId, head: pin(index).head }];
  const cases: [string, Row[]][] = [
    ["hole", [start(0), [1, end(1)]]],
    ["repeat", [start(0), start(1), [1, end(0)], [2, end(0)]]],
    ["past plan", [start(4)]],
    ["no pin", [[1, end(0)]]],
  ];
  for (const [name, steps] of cases) {
    rows.clear();
    rows.set(0, indexed);
    for (const [position, body] of steps) rows.set(position, body);
    await assert.rejects(read(), /Invalid delegation progress/, name);
  }
});

test("only a settled round can pin a closing source, distinct from a journal", async (t) => {
  const { write, read, pin } = await delegationRows(t);
  await write(indexed);
  const closing = {
    closing: { runId: pin(4).runId, head: { headRevision: "combined", compositionKey: digest("union") } },
  };
  await assert.rejects(write(closing));
  for (const index of [1, 0]) {
    await write(pin(index));
    await write({ index, runId: pin(index).runId, end: { outcome: "failed" } });
  }
  for (const index of [2, 3]) await write({ index, end: { outcome: "skipped" } });
  await assert.rejects(
    write({ closing: { ...closing.closing, head: { ...closing.closing.head, journalId: "journal" } } }),
  );
  await assert.rejects(write({ closing: { ...closing.closing, runId: pin(0).runId } }), /Invalid closing pin/);
  await write(closing);
  await write(closing);
  await write({ compositionRefusal: "overlap", target: "closing" });
  await assert.rejects(write({ closing: { ...closing.closing, head: pin(0).head } }));
  assert.deepEqual((await read())?.indexed?.closing, closing.closing);
  assert.deepEqual((await read())?.closingHead, closing.closing.head);
});

test("ordered closing still names the last committed success across failures and reports", async (t) => {
  const { rows, read } = await delegationRows(t);
  rows.set(0, indexed.decision);
  rows.set(1, { outcome: "done", head: { headRevision: "first", journalId: "one" }, reportRef: "report" });
  rows.set(2, { outcome: "done", head: { headRevision: "second", journalId: "two" }, reportRef: "report" });
  rows.set(3, { outcome: "failed" });
  rows.set(4, { outcome: "done", reportRef: "report" });
  assert.equal((await read())?.closingHead?.headRevision, "second");
});

test("a composition refusal survives a lost reply and bars further launches", async (t) => {
  const { write, read, pin } = await delegationRows(t);
  await write(indexed);
  const refusal = { compositionRefusal: "overlap", target: 0 };
  await write(refusal);
  await write(refusal);
  assert.equal((await read())?.indexed?.compositionRefusal, "overlap");
  await write({ compositionRefusal: "missing_object", target: 0 });
  assert.equal((await read())?.indexed?.compositionRefusal, "overlap");
  await assert.rejects(write(pin(0)), { code: "invalid_request", reason: "overlap" });
});

test("a late failed attempt cannot poison a pin another attempt has returned", async (t) => {
  const { write, read, pin } = await delegationRows(t);
  await write(indexed);
  await write(pin(0));
  const late = { compositionRefusal: "missing_mirror", target: 0 };
  await write(late);
  assert.equal((await read())?.indexed?.compositionRefusal, undefined);
  await write(pin(1));
});

// A waiting ticket has no slot to list. Name the sibling that already holds this item's place.
test("only an additional helper yields to another ticket, never its resident or a closing writer", async (t) => {
  const fence = aFence();
  const { runId, attemptId } = fence;
  const pool = {
    pool_id: "pool",
    host_id: "host",
    profile_id: "main",
    provider: "local",
    provider_account_ref: "account",
    total_slots: 2,
  };
  let resident = false;
  let waiting = true;
  const ctx = await session(t, (sql) => {
    if (sql.startsWith("select * from public.run_fences"))
      return [
        {
          run_id: runId,
          generation: "1",
          attempt_id: attemptId,
          prior_attempt_id: attemptId,
          reason: "new_attempt",
          terminal: false,
          run_state: { tag: "requested", runId },
        },
      ];
    if (sql.includes("public.lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("public.admission_policy")) return [{ mode: "manual", max_open: 2, revision: 1, draining: false }];
    if (sql.includes("as competing"))
      return [{ request_id: "first", run_id: "sibling", ended: false, competing: true }];
    if (sql.startsWith("select p.* from public.capacity_pools")) return [pool];
    if (sql.includes("r.release_reason in")) return resident ? [{ run_id: runId }] : [];
    if (sql.includes("unnest($1::varchar[]) u(run_id)"))
      return [runId, "sibling"].map((id) => ({ run_id: id, item_id: "item" }));
    if (sql.includes("as account_busy")) return waiting ? [{ ...pool, account_busy: false }] : [];
    if (sql.includes("set reservation_id=")) return [{}];
    return [];
  });
  const admit = (assignmentId = "helper-writer-1") =>
    admitCapacitySlot(
      ctx,
      {
        projectId: ctx.projectId,
        runId,
        fence,
        requestId: "next",
        profileId: "main",
        assignmentId: aLogicalTurn({ assignmentId }).assignmentId,
      },
      { reservationId: "slot", grantedAt: "2026-01-01T00:00:00.000Z" },
    );
  assert.deepEqual(await admit(), { variant: "unavailable", reason: "no_slot", heldBy: ["sibling"] });
  assert.equal((await admit("writer")).variant, "granted");
  resident = true;
  assert.equal((await admit()).variant, "granted");
  resident = false;
  waiting = false;
  assert.equal((await admit()).variant, "granted");
});

// Empty history is not proof of zero cost. A missing report from any run also forces serial work.
test("helper width uses the writer's settings and all attempts on one snapshot", async (t) => {
  let cap = false;
  let maxOpen = 2;
  const attempts: unknown[] = [];
  const ctx = await session(t, (sql) => {
    if (sql.includes("public.admission_policy"))
      return [{ mode: "manual", max_open: maxOpen, revision: 1, draining: false }];
    if (sql.includes("as uncapped")) return [{ item_id: "item", uncapped: !cap }];
    if (sql.includes("public.turn_meter")) return attempts;
    return [];
  });
  const width = (parts = 3) => readTogether(ctx, (read) => read.helperWidth("writer", parts));
  assert.equal(await width(), 1);
  const usage = {
    run_id: "writer",
    generation: "1",
    logical_turn_seq: "1",
    provider: "local",
    model: "model",
    traversal_id: "stage",
    stage_id: "implement",
    received_at: null,
    new_input_tokens: "3",
    cached_input_tokens: "0",
    output_tokens: "1",
  };
  attempts.push(usage);
  assert.equal(await width(), 2);
  assert.equal(await width(1), 1);
  cap = true;
  assert.equal(await width(), 1);
  cap = false;
  maxOpen = 1;
  assert.equal(await width(), 1);
  maxOpen = 2;
  attempts.push({ ...usage, run_id: "earlier", new_input_tokens: null });
  assert.equal(await width(), 1);
});
