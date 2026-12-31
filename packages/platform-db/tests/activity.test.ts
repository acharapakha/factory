import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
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
  effectTransaction,
  openRepositories,
  pollRelay,
  type RelayTargets,
  readItem,
  readStageOutputs,
  readTogether,
  reconcileTrackerUpdates,
  recordActivity,
  recordCitation,
  recordItemTransition,
  recordSettingsLayer,
  recordSnapshot,
  recordStageFinal,
  recoverStageTurns,
  relayOnce,
  reserveTurn,
  stageDelegation,
  TransactionError,
} from "../src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const projectId = "10000000-0000-4000-8000-000000000001";
const worker = { kind: "service", actorId: "worker", instanceId: "local" } as const;
async function session(
  respond: (sql: string, params: readonly unknown[]) => unknown[],
  onCommand: (command: string) => void = () => {},
  updateBegun?: () => boolean,
) {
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
      if (typeof q === "string") {
        onCommand(q);
        if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
        return { rows: [{ unsafe: false }], command: q.toUpperCase() };
      }
      if (q.text.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
      return { rows: respond(q.text, params) };
    },
  }));
  const db = openRepositories(
    {
      host: "local",
      port: 5432,
      database: "factory",
      password: { revealText: () => "test" },
      ready: { open: true },
      max: 1,
    },
    undefined,
    updateBegun,
  );
  registerTestCleanup(() => db.close());
  const scope = await db.resolveScope(worker, projectId);
  if (!scope.ok) expect.unreachable();
  return scope.value;
}

const placement = {
  workflowId: "narrow",
  effectSeq: 1,
  machineId: "host",
  resolvedAt: "2026-01-01T00:00:00.000Z",
  labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
  provenanceRef: "origin",
};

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
  decideItemEnd: () => "cancelled",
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

const reservation = {
  project_id: projectId,
  run_id: "run-1",
  assignment_id: "assignment-1",
  logical_turn_seq: "1",
  lineage: [aFence()],
};

const cancelKey = ["0b0f6c1e", "0c7c-5d1c-9d53-3d1f5a4a7c11"].join("-");
type Stored = { run_id: string; unfinished?: boolean };
/** A project in which item-1 is at work and the owner's cancel of it is due. */
function lostItem() {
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
      probe: async () => expect.unreachable(),
    });
  return { state, saved, facts, transactions, relay, sweep, reports };
}
const closed = (...runs: string[]) => ({ state: "closed", runs }) as const;

const second = {
  ...reservation,
  run_id: "run-2",
  assignment_id: "assignment-2",
  lineage: [aFence({ runId: "run-2" })],
};

async function delegationRows() {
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
  const pass = { current: true };
  const ctx = await session((sql, params) => {
    if (sql.includes("published_delegation") && params[0] === writer.runId) return [published];
    if (sql.includes("lock_labels")) return [{ cursor_id: "0" }];
    if (sql.includes("from public.items_projection")) return pass.current ? [{}] : [];
    if (sql.includes("from public.delegation_steps")) {
      return [...rows].sort(([a], [b]) => a - b).map(([position, body]) => ({ position, body }));
    }
    return [];
  });
  const read = () => readTogether(ctx, (r) => r.delegation(origin.runId));
  return { ctx, published, pass, rows, read };
}

describe("activity", () => {
  afterEach(() => {
    jest.useRealTimers();
    mock.restore();
  });

  it("a new run can reserve only after the previous holder has ended", async () => {
    const fence = aFence({ runId: "next" });
    const { assignmentId } = aLogicalTurn();
    let tag = "stopped";
    let reserved = true;
    let updating = false;
    const respond = (sql: string, params: readonly unknown[]) => {
      if (sql.includes("from public.run_fences") && sql.endsWith("for share"))
        return [
          {
            run_id: fence.runId,
            generation: String(fence.generation),
            attempt_id: fence.attemptId,
            prior_attempt_id: fence.attemptId,
            reason: "new_attempt",
            terminal: false,
            run_state: { tag: "idle", runId: fence.runId },
          },
        ];
      if (sql.includes("join public.assembly_results")) return [{}];
      if (sql.includes("update public.turns") && params[0] === assignmentId) {
        if (sql.includes(`'${tag}'`)) reserved = false;
        return [];
      }
      if (sql.includes("insert into public.turns")) return reserved ? [] : [{ logical_turn_seq: "2" }];
      return [];
    };
    const ctx = await session(respond, undefined, () => updating);
    const reserve = () =>
      reserveTurn(ctx, { projectId: ctx.projectId, assignmentId, fence, requestId: "next" }, testRunRules);
    await expect(reserve()).rejects.toThrow(/turn_already_reserved/);
    for (tag of ["completed", "cancelled", "superseded", "failed"]) {
      reserved = true;
      expect(await reserve()).toStrictEqual(
        aLogicalTurn({ projectId: ctx.projectId, assignmentId, logicalTurnSeq: 2 }),
      );
    }
    // The run may have been granted its slot before an update began. It asks again until the update is over.
    updating = true;
    await expect(reserve()).rejects.toMatchObject({ code: "update_begun", final: false });
  });

  it("a tracker queue conflict without a switch-off record fails reconciliation", async () => {
    const ctx = await session((sql) => {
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
    await expect(reconcileTrackerUpdates(ctx, () => "started")).rejects.toThrow(/Tracker update was not queued/);
  });

  it("a delegation with a lone surrogate is a final refusal before storage", async () => {
    const ctx = await session(() => expect.unreachable("Invalid plan reached storage"));
    const request = { logicalTurn: aLogicalTurn({ projectId }), fence: aFence() };
    for (const part of [
      { objective: "Check \ud800", paths: ["src"] },
      { objective: "Check", paths: ["src/\udc00"] },
    ]) {
      const proposal = { plan: { parts: [part] }, admissionRef: "admitted" };
      await expect(stageDelegation(ctx, request, proposal, testChannelRules)).rejects.toMatchObject({
        code: "invalid_request",
        final: true,
      });
    }
  });

  // A resumed writer can retry its tool call. Only the live attempt may recover the original slot.
  it("a delegation follows its reserved turn across native adoption", async () => {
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
    const ctx = await session((sql) => {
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
    await expect(stageDelegation(ctx, { logicalTurn, fence: first }, proposal, testChannelRules)).rejects.toThrow(
      /attempt_superseded/,
    );
    const retry = await stageDelegation(ctx, { logicalTurn, fence }, proposal, testChannelRules);
    expect<unknown>(retry).toStrictEqual({ ...request, adoptedFences: [fence] });
  });

  // A contradictory abandonment must be refused regardless of which attempt currently holds the fence.
  it("only nothing presented can mark a turn as never launched", async () => {
    const ctx = await session(() => expect.unreachable("unexpected query"));
    const logicalTurn = aLogicalTurn({ projectId });
    const fence = aFence();
    for (const event of ["failover_fresh_session", "fresh_rehydration", "stop_or_cancel"] as const)
      await expect(
        abandonTurn(ctx, { logicalTurn, fence, event, notLaunched: true }, testRunRules),
      ).rejects.toMatchObject({
        code: "invalid_request",
      });
  });

  // A retry must compare canonical input before invoking business code, even when keys arrive in a different order.
  it("a stored activity wins on replay and a changed request never runs", async () => {
    const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: { b: 2, a: 1 } };
    const stored = { operation: "save", input_digest: digest({ a: 1, b: 2 }).slice(7), result: { original: true } };
    const ctx = await session((sql) => {
      if (sql.startsWith("insert into public.activity_results")) return [];
      if (sql.includes("from public.activity_results")) return [stored];
      throw new Error("unexpected query");
    });
    let calls = 0;
    const write = async () => ({ result: ++calls });
    expect(await recordActivity(ctx, request, write)).toStrictEqual(stored.result);
    for (const change of [{ input: { a: 2, b: 1 } }, { operation: "other" }]) {
      await expect(recordActivity(ctx, { ...request, ...change }, write)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    }
    await expect(recordActivity({ ...ctx }, request, write)).rejects.toThrow(/not_found/);
    if (calls !== 0) expect.unreachable();
  });

  // A kind may prefix another. Lock tuple order must still be independent of emission order.
  it("aggregate locks are sorted and feed positions preserve emission order", async () => {
    const locks: unknown[][] = [];
    const feed: unknown[][] = [];
    const ctx = await session((sql, params) => {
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
    await expect(
      recordActivity(ctx, request, async () => ({
        result: 1,
        entries: entries.map((entry) => ({ ...entry, body: { ...entry.body, statement: "bad\0output" } })),
      })),
    ).rejects.toThrow(/INVALID_NUL/);
    await recordActivity(ctx, request, async () => ({
      result: 1,
      entries,
    }));
    expect(locks).toStrictEqual([
      ["a", "key", 1],
      ["a0", "key", 2],
      ["head", 3],
    ]);
    expect(feed).toStrictEqual([
      [10, "event0", "a0", "key", 6],
      [11, "event1", "a", "key", 7],
      [12, "event2", "a0", "key", 7],
    ]);
  });

  // Inputs are known before claiming. Callback data first exists after the claim and must never reach jsonb.
  it("NUL in a request, result or key is named before sending the value", async () => {
    const sent: string[] = [];
    const ctx = await session((sql) => {
      sent.push(sql);
      return sql.startsWith("insert") ? [{}] : [];
    });
    const request = { workflowId: "wf", effectSeq: 1, operation: "store", input: {} };
    await expect(recordActivity(ctx, { ...request, input: "a\0b" }, async () => ({ result: 1 }))).rejects.toThrow(
      /INVALID_NUL/,
    );
    if (sent.length !== 0) expect.unreachable();
    for (const result of ["a\0b", { "\0": 1 }])
      await expect(recordActivity(ctx, request, async () => ({ result }))).rejects.toThrow(/INVALID_NUL/);
    if (!sent.every((q) => q.includes("activity_results") && !q.startsWith("update"))) expect.unreachable();
  });

  // A stored array must reach jsonb as JSON, and the snapshot must contain exactly what the domain resolved.
  it("settings preserve domain values and bind policy and operational hashes separately", async () => {
    const saved: unknown[] = [];
    const ctx = await session((sql, params) => {
      if (sql.includes("from public.activity_results")) return [];
      if (sql.includes("public.activity_results")) return [{}];
      if (sql.startsWith("insert into public.settings_snapshots")) saved.push(...params);
      return [];
    });
    const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
    const output = await recordSnapshot(ctx, placement, request, resolveTestSettings);
    const expected = resolveTestSettings({});
    expect(output.values).toStrictEqual(expected.values);
    expect(output.provenance).toStrictEqual(expected.provenance);
    const raw = saved.at(-1);
    if (typeof raw !== "string") expect.unreachable();
    const snapshot: unknown = JSON.parse(String(raw));
    if (!validateSettingsSnapshot(snapshot)) expect.unreachable();
    expect(saved.slice(5, 8)).toStrictEqual([
      Buffer.from(snapshot.policyHash.slice(7), "hex"),
      Buffer.from(snapshot.snapshotHash.slice(7), "hex"),
      "[]",
    ]);
    expect(snapshot.snapshotHash).not.toBe(snapshot.policyHash);
    await expect(
      recordSnapshot(ctx, placement, { ...request, expectedSnapshotRef: output.snapshotRef }, resolveTestSettings),
    ).rejects.toThrow(/pins unsupported/);
  });

  // A caller can supply a dynamic map, but only the authenticated scope can select project policy.
  it("snapshot subjects cannot replace project policy or name unknown layers", async () => {
    const ctx = await session((sql) => (sql.startsWith("select") ? [] : [{}]));
    const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
    for (const key of ["project", "user", "machine", "unknown", "constructor"]) {
      const subjects = { stage: "build", [key]: "other" };
      await expect(recordSnapshot(ctx, { ...placement, subjects }, request, resolveTestSettings)).rejects.toThrow(
        /Invalid local layer/,
      );
    }
  });

  // An absent narrow layer cannot suppress a project read or change the retry identity.
  it("undefined selectors are omitted when reading layers", async () => {
    const reads: unknown[] = [];
    const ctx = await session((sql, params) => {
      if (sql.includes("from public.settings_layers")) reads.push(params);
      return sql.startsWith("select") ? [] : [{}];
    });
    const request = { scope: { projectId: ctx.projectId }, applyPoint: "next_stage" } as const;
    await recordSnapshot(ctx, { ...placement, subjects: { work_type: undefined } }, request, resolveTestSettings);
    expect(reads).toStrictEqual([["project", ctx.projectId]]);
  });

  // A replay must identify the selection even when neither stage has a stored layer yet.
  it("changing snapshot subjects conflicts before resolution", async () => {
    let stored: unknown;
    let hash: unknown;
    const ctx = await session((sql, params) => {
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
    await expect(save("ship")).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(
      await recordSnapshot(
        ctx,
        { ...placement, subjects: { stage: "build", role: undefined } },
        request,
        resolveTestSettings,
      ),
    ).toStrictEqual(original);
  });

  // RLS hides missing tenant predicates in ordinary reads. Inspect the commands the driver receives.
  it("item reads join each relation on project and local identity", async () => {
    const sent: string[] = [];
    const ctx = await session((sql) => {
      sent.push(sql);
      return [];
    });
    await readItem(ctx, "one");
    await readStageOutputs(ctx, "one");
    const [item, outputs] = sent;
    if (!(item && outputs)) expect.unreachable();
    expect(item).toMatch(/e\.project_id\s*=\s*i\.project_id/);
    expect(item).toMatch(/l\.project_id\s*=\s*i\.project_id/);
    expect(outputs).toMatch(/o\.project_id\s*=\s*i\.project_id/);
    expect(outputs).toMatch(/a\.project_id\s*=\s*latest\.project_id/);
  });

  // A machine patch can smuggle an unrelated policy key even when its operational keys are valid.
  it("policy and malformed layer values fail before claiming an activity", async () => {
    const ctx = await session(() => expect.unreachable("invalid layer reached the database"));
    for (const values of [
      { "machine.parallelism.max_sessions": 5, "policy.preset": "supervised" as const },
      { "machine.parallelism.max_sessions": -1 },
    ]) {
      await expect(
        recordSettingsLayer(
          ctx,
          { workflowId: "layer", effectSeq: 1 },
          {
            layer: "machine",
            subjectId: "host",
            values,
            expectedRevision: 0,
            effectiveFrom: "2026-01-01T00:00:00.000Z",
          },
        ),
      ).rejects.toThrow(/Invalid settings layer/);
    }
  });

  // A caller cannot turn a service into an owner by supplying an owner channel in the body.
  it("only authenticated authors can append citations and exact bytes determine the text digest", async () => {
    const ctx = await session((sql) => {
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
    await expect(recordCitation(ctx, id, { ...citation, kind: "owner_verbatim" }, provenance)).rejects.toThrow(
      /Invalid citation authority/,
    );
    await expect(recordCitation(ctx, id, { ...citation, text: "line\n" }, provenance)).rejects.toThrow(
      /Invalid citation evidence/,
    );
    expect(await recordCitation(ctx, id, citation, provenance)).toBe("quote");
  });

  // Projection replay depends on both the registered transition request and the decision that accompanied it.
  it("the transition fact preserves its scoped request and projection change", async () => {
    let stored: unknown;
    const ctx = await session((sql, args) => {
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
    if (!validateItemId(itemId)) expect.unreachable();
    const labels = { untrusted: true, uSources: ["source"], sensitive: false, sSources: [] };
    const observedAt = "2026-01-01T00:00:00.000Z";
    const causation = { variant: "root", correlationId: "source" } as const;
    const fact = {
      eventId: "intake",
      contexts: [{ kind: "item", id: itemId }] as const,
      labels,
      causation,
      servingBuild: "worker",
      provenance: {
        producer: worker,
        labels,
        observedAt,
        sourceKind: "unknown",
        provenanceId: "source",
        parentRefs: [],
      },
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
    await expect(
      recordItemTransition(ctx, { ...request, workflowId: "wi/two" }, { expectedRevision: 0 }, fact),
    ).rejects.toThrow(/Invalid item transition/);
    // Omitting the domain rule cannot bypass the wait check.
    const sourceItemId = "parent";
    if (!validateItemId(sourceItemId)) expect.unreachable();
    const links = [
      { projectId: ctx.projectId, sourceItemId, targetItemId: itemId, kind: "blocks" as const, evidenceRef: "cause" },
    ];
    await expect(recordItemTransition(ctx, request, { expectedRevision: 0, links }, fact)).rejects.toThrow(
      /Missing wait rule/,
    );
    expect(await recordItemTransition(ctx, request, { expectedRevision: 0 }, fact)).toStrictEqual({
      itemId,
      revision: 1,
      recordedAt: observedAt,
    });
    expect(stored).toStrictEqual({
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
    expect(stored).toMatchObject({ factType: "item.outline", statement: "Failed. Reason: journal_unread." });
  });

  it("sends nothing when the claim returns at the delivery deadline", async () => {
    jest.useFakeTimers();
    const ctx = await session((sql) => {
      if (sql.includes("with due")) jest.advanceTimersByTime(20);
      return answer(sql, dispatch);
    });
    let sends = 0;
    const result = await relayOnce(
      ctx,
      {
        ...targets,
        async dispatch() {
          sends++;
          return "delivered";
        },
      },
      25,
    );
    expect(sends).toBe(0);
    expect(result).toMatchObject({ state: "pending", code: "uncertain" });
  });

  // A hung target must see cancellation before the row can be claimed again.
  it("relay timeout aborts wake, check and dispatch and prevents a late resend", async () => {
    let row = wake;
    const ctx = await session((sql) => (sql.includes("with due") ? [row] : [{}]));
    jest.useFakeTimers();
    const seen: AbortSignal[] = [];
    let sends = 0;
    const late = Promise.withResolvers<void>();
    const slow: RelayTargets = {
      decideItemEnd: () => "cancelled",
      async check(_, limit) {
        seen.push(limit.signal);
        jest.advanceTimersByTime(20);
        await late.promise;
        return "absent";
      },
      async dispatch(_, limit) {
        sends++;
        seen.push(limit.signal);
        jest.advanceTimersByTime(20);
        await late.promise;
        return "delivered";
      },
      inspect: targets.inspect,
      async publishWake(_topic, _event, signal) {
        seen.push(signal);
        jest.advanceTimersByTime(20);
        await late.promise;
      },
    };
    try {
      for (row of [wake, dispatch, { ...dispatch, attempt_count: 2 }]) {
        const result = await relayOnce(ctx, slow, 25);
        if (result?.state !== "pending") expect.unreachable();
        if (result.code !== "uncertain") expect.unreachable();
        if (!seen.at(-1)?.aborted) expect.unreachable();
      }
    } finally {
      late.resolve();
    }
    await late.promise;
    if (seen.length !== 3) expect.unreachable();
    if (sends !== 1) expect.unreachable();
  });

  // A permanent refusal and an exhausted retry window need distinct operator outcomes.
  it("failed wake and expired dispatch stop polling with safe reasons", async () => {
    let row = wake;
    const ctx = await session((sql) => answer(sql, row));
    const denied = await relayOnce(ctx, {
      ...targets,
      async publishWake() {
        throw Object.assign(new Error("private"), { nonRetryable: true });
      },
    });
    if (denied?.state !== "dead") expect.unreachable();
    if (denied.code !== "publication_rejected") expect.unreachable();
    row = { ...dispatch, age: 86400, attempt_count: 2 };
    let sends = 0;
    const expired = await relayOnce(ctx, {
      ...targets,
      async dispatch() {
        sends++;
        return "uncertain";
      },
    });
    if (expired?.state !== "dead") expect.unreachable();
    if (expired.outcome !== "retry_exhausted") expect.unreachable();
    if (expired.code !== "retry_exhausted") expect.unreachable();
    if (sends !== 0) expect.unreachable();
  });

  const intakeRow = {
    ...dispatch,
    contract: "urn:factory:pipeline:BoundIntakeSignal:1",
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
  it("after six days only a provably unsent open start can still be sent", async () => {
    const row = { ...intakeRow, open_start: true, age: 6 * 86400, attempt_count: 2, delivery_outcome: "" };
    const ctx = await session((sql) => answer(sql, row));
    expect((await relayOnce(ctx, targets))?.state).toBe("pending");
    expect((await relayOnce(ctx, { ...targets, check: async () => "duplicate" }))?.outcome).toBe("duplicate");
    row.age--;
    expect((await relayOnce(ctx, targets))?.state).toBe("delivered");
    row.age *= 2;
    row.delivery_outcome = "never_sent";
    const refused = await relayOnce(ctx, { ...targets, dispatch: async () => "target_rejected" });
    expect(refused?.outcome).toBe("never_sent");
    expect((await relayOnce(ctx, targets))?.state).toBe("delivered");
  });

  // The projection may already be final while the workflow still waits for handlers.
  it("ended intake uses only evidence for its own row and exposes rejection on first send and retry", async () => {
    const row = { ...intakeRow, ended: true };
    const ctx = await session((sql) => answer(sql, row));
    for (const attempt of [1, 2]) {
      row.attempt_count = attempt;
      const rejected = await relayOnce(ctx, targets);
      if (rejected?.state !== "dead") expect.unreachable();
      if (rejected.outcome !== "target_rejected") expect.unreachable();
      if (rejected.code !== "target_rejected") expect.unreachable();
    }
    if (
      (
        await relayOnce(ctx, {
          ...targets,
          async check() {
            return "duplicate";
          },
        })
      )?.outcome !== "duplicate"
    )
      expect.unreachable();
  });

  // A bad command must leave a final receipt in the same transaction as the failed row.
  it("a failed delivery declines its receipt with the reported code", async () => {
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
    const ctx = await session((sql, params) => {
      if (sql.includes("with due")) return [{ ...dispatch, receipt_key: dispatch.dedupe_key, contract: "unknown" }];
      if (sql.includes("settle_receipt")) {
        settled = params;
        return [{ receipt: { ...receipt, disposition: params[1], decline: JSON.parse(String(params[2])) } }];
      }
      return [{}];
    });
    const result = await relayOnce(ctx, targets);
    if (result?.state !== "dead") expect.unreachable();
    expect(settled).toStrictEqual([
      dispatch.dedupe_key,
      "declined",
      JSON.stringify({ code: result.code, recovery: { variant: "none" } }),
    ]);
  });

  // A resolver can return a valid connection for the wrong project.
  it("polling rejects a foreign bus before publishing", async () => {
    const stop = new AbortController();
    let claimed = false;
    const ctx = await session((sql, params) => {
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
      if (result.state !== "dead") expect.unreachable();
      if (result.code !== "publication_rejected") expect.unreachable();
    });
    if (published !== false) expect.unreachable();
  });

  // A missed wake must not stop polling. A stalled broker must not occupy a dispatch poller.
  it("idle pollers resume dispatch while wakes wait and drain on abort", async () => {
    const stop = new AbortController();
    const release = Promise.withResolvers<void>();
    let wakes = 0;
    let polls = 0;
    const ctx = await session((sql, params) => {
      if (!sql.includes("with due")) return [{}];
      if (params[2] === 2) return [{ ...wake, id: String(++wakes) }];
      return ++polls === 3 ? [dispatch] : [];
    });
    const reports: string[] = [];
    const busFor = () => ({ projectId, publishWake: () => release.promise });
    jest.useFakeTimers();
    const polling = pollRelay(
      ctx,
      { ...targets, busFor },
      stop.signal,
      (result) => {
        reports.push(result.state);
        stop.abort();
        release.resolve();
      },
      async () => {},
    );
    await jest.advanceTimersByTimeAsync(1000);
    await polling;
    expect(wakes).toBe(2);
    expect(reports).toStrictEqual(["delivered", "published", "published"]);
  });

  // A known refusal must not share the code of an exhausted transport failure.
  it("permanent dispatch errors stop at once and uncertain lookups expire without resending", async () => {
    let row = dispatch;
    const ctx = await session((sql) => answer(sql, row));
    const refused = await relayOnce(ctx, {
      ...targets,
      async dispatch() {
        throw Object.assign(new Error("private"), { nonRetryable: true });
      },
    });
    if (refused?.state !== "dead") expect.unreachable();
    row = { ...dispatch, age: 86400, attempt_count: 3 };
    const expired = await relayOnce(ctx, {
      ...targets,
      async check() {
        throw new Error("offline");
      },
    });
    if (expired?.state !== "dead") expect.unreachable();
    expect(expired.code).not.toBe(refused.code);
    if (expired.outcome !== "retry_exhausted") expect.unreachable();
  });

  // The result save must not silently wait for an operation the callback left behind.
  it("an unfinished inbox operation aborts the activity", async () => {
    const ctx = await session((sql) => (sql.startsWith("select") ? [] : [{}]));
    const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: {} };
    await expect(
      recordActivity(ctx, request, async (ops) => {
        void ops.consume("reader", "event");
        return { result: 1 };
      }),
    ).rejects.toThrow(/Transaction rejected/);
  });

  // A caller may retain the operations and hide their errors while the result is being saved.
  it("an inbox call during result storage is refused and aborts the activity", async () => {
    let late: (() => Promise<boolean>) | undefined;
    let refusal: Promise<void> | undefined;
    const sent: string[] = [];
    const ctx = await session((sql) => {
      sent.push(sql);
      if (sql.startsWith("update public.activity_results") && late)
        refusal = expect(late()).rejects.toThrow(/Transaction rejected/);
      return sql.startsWith("select") ? [] : [{}];
    });
    const request = { workflowId: "wf", effectSeq: 1, operation: "save", input: {} };
    await expect(
      recordActivity(ctx, request, async (ops) => {
        late = () => ops.consume("reader", "event");
        return { result: 1 };
      }),
    ).rejects.toThrow(/Transaction rejected/);
    if (!refusal) expect.unreachable();
    await refusal;
    if (!sent.every((sql) => !sql.includes("public.inbox"))) expect.unreachable();
  });

  // Why: without a workflow nobody else can store the end, and one open item keeps every other out of the project.
  it("a cancel ends an item whose workflow is closed, together with its receipt", async () => {
    const { state, saved, facts, transactions, relay } = lostItem();
    state.runs = [{ run_id: "run-1" }];
    state.route = [{ stageId: "implement", traversalId: "trv-1" }];
    const result = await relay({ "item-1": closed("run-1"), "run-1": closed() }, "target_not_found");
    if (result?.state !== "delivered") expect.unreachable();
    expect([saved.item?.[3], saved.item?.[10], saved.receipt]).toStrictEqual(["cancelled", "workflow_gone", "applied"]);
    // The stored end of the run gives its slot to the next item.
    expect(saved.ended).toStrictEqual(["run-1", "cancelled"]);
    // A turn that comes late finds no live attempt.
    expect(saved.fence).toStrictEqual(["run-1", 2, null, "stop", false]);
    expect(transactions.filter((writes) => writes.includes("item")).map((writes) => writes.toSorted())).toStrictEqual([
      ["abandon run-1", "delivery", "fact", "fact", "item", "lock run-1", "receipt", "run"],
    ]);
    const [transition, outline] = facts;
    if (!(transition && outline)) expect.unreachable();
    if (transition.body.factType !== "item.transition") expect.unreachable();
    if (transition.body.statement !== '{"endedWithoutWorkflow":true,"cancelledRuns":["run-1"]}') expect.unreachable();
    if (outline.body.factType !== "item.outline") expect.unreachable();
    if (outline.body.statement !== "Cancelled. Stage: implement. Reason: workflow_gone.") expect.unreachable();
    expect(outline.inputs).toStrictEqual([{ kind: "ledger", id: transition.id }]);
    expect(outline.provenance.parentRefs).toStrictEqual([transition.id]);
  });

  // A later sweep cannot prove closure if the missing history never returns.
  it("accepting missing run history gives back the turn of the run being cancelled", async () => {
    const { state, saved, transactions, relay } = lostItem();
    state.runs = [{ run_id: "run-1" }];
    state.reserved = [reservation];
    state.reason = "End item-1 even though its workflows may still run and publish";
    state.payload.expectedRevision = "3";
    const result = await relay({ "item-1": closed(), "run-1": { state: "missing" } }, "target_not_found");
    if (result?.state !== "delivered") expect.unreachable();
    expect(saved.ended).toStrictEqual(["run-1", "cancelled"]);
    if (!transactions.find((writes) => writes.includes("receipt"))?.includes("abandon run-1")) expect.unreachable();
  });

  // A host journal must never block the stop or leave a reservation behind.
  it("cancelling an unfinished run gives back its turn without asking the host", async () => {
    const { state, transactions, relay } = lostItem();
    state.runs = [{ run_id: "run-1" }];
    state.reserved = [reservation];
    const check = mock(async () => false);
    state.canAbandon = check;
    const result = await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found");
    if (result?.state !== "delivered") expect.unreachable();
    expect(check.mock.calls.length).toBe(0);
    if (!transactions.find((writes) => writes.includes("run"))?.includes("abandon run-1")) expect.unreachable();
  });

  // A missing history accepted by the owner still says nothing about the run's last turn.
  it("a lost item's cancel gives back only a confirmed child's turn without cancelling the child again", async () => {
    for (const known of [true, false]) {
      const { state, saved, transactions, relay, facts } = lostItem();
      state.runs = [{ run_id: "run-1", unfinished: false }];
      state.reserved = [reservation];
      state.reason = "End item-1 even though its workflows may still run and publish";
      state.payload.expectedRevision = "3";
      const run = known ? closed() : { state: "missing" as const };
      if ((await relay({ "item-1": closed(), "run-1": run }, "target_not_found"))?.state !== "delivered")
        expect.unreachable();
      expect(saved.ended).toStrictEqual([]);
      expect(JSON.parse(facts[0]?.body.statement ?? "{}").cancelledRuns).toStrictEqual([]);
      const end = transactions.find((writes) => writes.includes("receipt"));
      expect(end?.filter((s) => s.endsWith("run-1"))).toStrictEqual(known ? ["lock run-1", "abandon run-1"] : []);
      expect(state.reserved).toStrictEqual(known ? [] : [reservation]);
    }
  });

  // One unreadable journal keeps only its own reservation. The sweep can encounter it again after release.
  for (const path of ["relay", "sweep"])
    it(`an unreadable journal lets the ${path} finish the item and inspect the next run`, async () => {
      const { state, saved, transactions, relay, sweep, reports } = lostItem();
      state.reserved = [reservation, second];
      state.runs = state.reserved.map(({ run_id }) => ({ run_id, unfinished: false }));
      state.canAbandon = async (turn) => {
        if (turn.assignmentId === reservation.assignment_id) throw new Error("journal_invalid");
        return true;
      };
      if (path === "relay") {
        const result = await relay({ "item-1": closed(), "run-1": closed(), "run-2": closed() }, "target_not_found");
        if (result?.state !== "delivered") expect.unreachable();
        if (saved.item?.[3] !== "cancelled") expect.unreachable();
      } else {
        state.status = "failed";
        state.active = true;
        await sweep(async () => closed());
        expect<unknown>(state.active).toBe(false);
        if (!(transactions.flat().indexOf("abandon run-2") < transactions.flat().indexOf("release")))
          expect.unreachable();
      }
      expect(state.reserved).toStrictEqual([reservation]);
      expect(
        transactions.filter((tx) => tx.includes("abandon run-2")).map((tx) => tx.filter((s) => s.endsWith("run-2"))),
      ).toStrictEqual([["lock run-2", "abandon run-2"]]);
      expect(reports[0] ?? "").toMatch(/run-1.*unreadable journal/);
      await sweep(async () => closed());
      if (reports.length !== 1) expect.unreachable();
    });

  it("stage recovery checks cleanup for every inspected run, including those already ended", async () => {
    const { state, sweep } = lostItem();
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
    expect(checked).toStrictEqual([["run-1", "run-2"]]);
    if (!state.active) expect.unreachable();
  });

  // Only a host failure may be treated as a blocked reservation.
  it("recovery propagates cancellation and storage loss during a turn check", async () => {
    for (const error of [new DOMException("cancelled", "AbortError"), new TransactionError("unavailable")]) {
      const { state, sweep, reports } = lostItem();
      state.reserved = [reservation];
      state.canAbandon = async () => {
        throw error;
      };
      await expect(sweep(async () => closed())).rejects.toMatchObject(error);
      expect(reports).toStrictEqual([]);
      expect(state.reserved).toStrictEqual([reservation]);
    }
  });

  // A state that the database never accepts would otherwise keep every later run waiting.
  it("a run that the database refuses doesn't hold up the next one", async () => {
    const { state, sweep, reports } = lostItem();
    state.reserved = [reservation, second];
    state.refused = "run-1";
    await sweep(async () => closed());
    expect(state.reserved).toStrictEqual([reservation]);
    expect(reports).toStrictEqual(["Turn inspection failed for run-1. Will retry."]);
  });

  // A stage can be released before its run gives back the turn. Only a closed workflow and a checked host suffice.
  it("a leftover turn waits for workflow closure and the host journal, then takes the run lock", async () => {
    const { state, transactions, sweep, reports } = lostItem();
    state.reserved = [reservation];
    await sweep(async () => ({ state: "open" }));
    for (const status of ["missing", "incomplete"] as const) {
      for (let i = 0; i < 2; i++) await sweep(async () => ({ state: status, runs: [] }));
      if (reports.length !== 1) expect.unreachable();
      expect(reports.pop() ?? "").toMatch(new RegExp(`run-1.*${status}.*ending the item`, "i"));
    }
    await sweep(async () => {
      throw new Error("offline");
    });
    reports.length = 0;
    state.canAbandon = async () => false;
    await sweep(async () => closed());
    await sweep(async () => closed());
    if (reports.length !== 1) expect.unreachable();
    expect(reports[0] ?? "").toMatch(/run-1.*host cleanup.*sealed/);
    expect(transactions.flat()).toStrictEqual([]);
    state.canAbandon = async (turn, lineage) => turn.assignmentId === "assignment-1" && lineage[0]?.runId === "run-1";
    await sweep(async (target) => (target.kind === "run" && target.runId === "run-1" ? closed() : { state: "open" }));
    expect(transactions.filter((tx) => tx.length)).toStrictEqual([["lock run-1", "abandon run-1"]]);
  });

  // A slow or unreachable server must not delay the next stage sweep for a whole page.
  for (const stop of ["deadline", "offline"])
    it(`the leftover pass stops at the first ${stop} and resumes at the next run`, async () => {
      const { state, sweep } = lostItem();
      state.reserved = [reservation, second, { ...second, run_id: "run-3", lineage: [aFence({ runId: "run-3" })] }];
      let now = 1000;
      spyOn(Date, "now").mockImplementation(() => now);
      const seen: string[] = [];
      const deadlines: number[] = [];
      await sweep(async (target, deadline) => {
        if (target.kind !== "run") expect.unreachable();
        seen.push(target.runId);
        deadlines.push(deadline);
        if (stop === "offline" && target.runId === "run-2") throw new Error("offline");
        now += 15_000;
        return { state: "open" };
      });
      expect(seen).toStrictEqual(["run-1", "run-2"]);
      expect(deadlines).toStrictEqual([31_000, 31_000]);
      await sweep(async (target) => {
        if (target.kind !== "run") expect.unreachable();
        seen.push(target.runId);
        return { state: "open" };
      });
      expect(seen).toStrictEqual(["run-1", "run-2", "run-3"]);
    });

  // A full page of blocked runs must not hide another run indefinitely.
  it("a full sweep reports its limit, continues after the last run and wraps around", async () => {
    const page = Array.from({ length: 16 }, (_, i) => {
      const runId = `run-${10 + i}`;
      return { ...reservation, run_id: runId, lineage: [aFence({ runId })] };
    });
    const starts: unknown[] = [];
    const ctx = await session((sql, [after]) => {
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
        canAbandon: async () => expect.unreachable(),
        clean: async () => true,
        report: (line) => reports.push(line),
        probe: async () => expect.unreachable(),
      });
    expect(starts).toStrictEqual(["", "run-25", ""]);
    if (reports.length !== 1) expect.unreachable();
    expect(reports[0] ?? "").toMatch(/limit of 16/);
  });

  // Why: a change that may be merged must not look like work that was thrown away.
  it("the end of a lost item names the operation that was sent and never settled", async () => {
    const { state, saved, facts, relay } = lostItem();
    state.operation = `sha256:${"cd".repeat(32)}`;
    await relay({ "item-1": closed() }, "target_not_found");
    expect(saved.item?.[10]).toBe(`workflow_gone_while_shipping:${state.operation}`);
    if (facts[1]?.body.statement !== "Cancelled. Reason: workflow_gone_while_shipping.") expect.unreachable();
  });

  // Why: a delivered item was merged, so its lost workflow must not turn it into a failure.
  it("a delivered item whose workflow is gone closes and keeps its reason", async () => {
    const { state, saved, facts, relay } = lostItem();
    state.status = "delivered";
    state.endReason = "merged_by_owner";
    await relay({ "item-1": closed() }, "target_not_found");
    expect([saved.item?.[3], saved.item?.[10]]).toStrictEqual(["closed", "merged_by_owner"]);
    expect(facts.map((f) => f.body.factType)).toStrictEqual(["item.transition"]);
  });

  it("a delivered item stays delivered but reports an unproven end", async () => {
    const { state, saved, relay } = lostItem();
    state.status = "delivered";
    state.endReason = "merged_by_owner";
    state.reason = "End item-1 even though its workflows may still run and publish";
    state.payload.expectedRevision = "3";
    await relay({ "item-1": { state: "missing" } }, "target_not_found");
    expect([saved.item?.[3], saved.item?.[10]]).toStrictEqual(["closed", "workflow_end_unproven"]);
  });

  // Why: a run without a live attempt has nothing to fence off, and its end must still be stored.
  it("a run that was already stopped ends without another bump", async () => {
    const { state, saved, relay } = lostItem();
    state.runs = [{ run_id: "run-1" }];
    state.attempt = false;
    if ((await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found"))?.state !== "delivered")
      expect.unreachable();
    expect([saved.fence, saved.ended]).toStrictEqual([undefined, ["run-1", "cancelled"]]);
  });

  // Why: the owner decided on what they saw. That check must not vanish together with the workflow.
  it("a cancel for another revision of a lost item is declined", async () => {
    for (const [expectedRevision, receipt] of [
      ["2", "declined"],
      ["3", "applied"],
    ] as const) {
      const { state, saved, relay } = lostItem();
      state.payload.expectedRevision = expectedRevision;
      await relay({ "item-1": closed() }, "target_not_found");
      if (saved.receipt !== receipt) expect.unreachable();
      if (receipt === "applied") continue;
      if (saved.item !== undefined) expect.unreachable();
      expect(saved.detail).toStrictEqual({ code: "stale_revision", recovery: { variant: "none" } });
    }
  });

  // Why: waiting for a writer that waits for this one is a deadlock, and a relay that fails keeps its claim for a minute.
  it("a cancel is tried again soon when a writer holds the lost item or its run", async () => {
    for (const locked of ["run", "item"] as const) {
      const { state, saved, relay } = lostItem();
      state.runs = [{ run_id: "run-1" }];
      state.locked = locked;
      const result = await relay({ "item-1": closed(), "run-1": closed() }, "target_not_found");
      expect([result?.state, result?.code, saved], locked).toStrictEqual(["pending", "uncertain", { ended: [] }]);
    }
  });

  // Why: ending an item that still works would let two items change the project at once.
  it("an item stays open while its end or the end of one of its runs is not confirmed", async () => {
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
      const { state, saved, relay } = lostItem();
      Object.assign(state, change);
      const result = await relay(presence, "target_not_found");
      expect([result?.state, result?.code, saved], name).toStrictEqual(["pending", "uncertain", { ended: [] }]);
    }
  });

  // A missing predecessor may hide a run that did not record anything. The retained runs still count.
  it("an owner can accept missing history but cannot override an open run", async () => {
    const item = { state: "incomplete", runs: ["run-1"] } as const;
    const { state, saved, relay, facts } = lostItem();
    state.reason = "End item-1 even though its workflows may still run and publish";
    state.operation = "op-1";
    const ask = (run: Awaited<ReturnType<RelayTargets["inspect"]>>) =>
      relay({ "item-1": item, "run-1": run }, "target_not_found");
    if ((await ask(closed()))?.outcome !== "workflow_missing") expect.unreachable();
    state.payload.expectedRevision = "3";
    if ((await relay({ "item-1": { state: "open" } }, "target_not_found"))?.state !== "pending") expect.unreachable();
    if ((await ask({ state: "open" }))?.state !== "pending") expect.unreachable();
    if (saved.item !== undefined) expect.unreachable();
    if ((await ask(closed()))?.state !== "delivered") expect.unreachable();
    if (saved.item?.[10] !== "workflow_end_unproven:op-1") expect.unreachable();
    if (JSON.parse(facts[0]?.body.statement ?? "{}").workflowEndUnproven !== true) expect.unreachable();
    if (facts[1]?.body.statement !== "Cancelled. Reason: workflow_end_unproven.") expect.unreachable();
  });

  // Why: a declined pause would let the sweep restart the item and start a paid run.
  it("a pause, stop or resume of an item whose workflow is gone is stored without ending anything", async () => {
    for (const [variant, status, to] of [
      ["pause", "running", "paused"],
      ["stop", "running", "paused"],
      ["resume", "paused", "running"],
    ] as const) {
      const ask = async (presence: Parameters<ReturnType<typeof lostItem>["relay"]>[0], change: object = {}) => {
        const lost = lostItem();
        const { reasonRef: _, ...payload } = lost.state.payload;
        Object.assign(lost.state, { status, payload: { ...payload, variant } }, change);
        return { ...lost, result: await lost.relay(presence, "target_not_found") };
      };
      const { saved, facts } = await ask({ "item-1": closed() });
      expect([saved.item?.[3], saved.item?.[10], saved.receipt, saved.ended], variant).toStrictEqual([
        to,
        null,
        "applied",
        [],
      ]);
      expect(facts.map((f) => [f.body.factType, f.body.statement])).toStrictEqual([["item.transition", "{}"]]);
      const open = await ask({ "item-1": { state: "open" } });
      expect([open.result?.state, open.saved.item]).toStrictEqual(["pending", undefined]);
      for (const refused of [
        await ask({ "item-1": { state: "missing" } }),
        await ask({ "item-1": closed() }, { status: to }),
      ])
        expect([refused.result?.outcome, refused.saved.item, refused.saved.receipt]).toStrictEqual([
          "target_not_found",
          undefined,
          "declined",
        ]);
    }
  });

  // Why: only the owner's cancel of the whole item may end it, and only when the workflow is gone.
  it("another refusal or another command ends no item", async () => {
    const gone = { "item-1": closed() };
    for (const [change, answer] of [
      [{}, "target_rejected"],
      [{ variant: "pause", runId: "run-1", reasonRef: undefined }, "target_not_found"],
      [{ runId: "run-1" }, "target_not_found"],
    ] as const) {
      const { state, saved, relay } = lostItem();
      state.payload = JSON.parse(JSON.stringify({ ...state.payload, ...change }));
      if ((await relay(gone, answer))?.state !== "dead") expect.unreachable();
      expect([saved.item, saved.receipt]).toStrictEqual([undefined, "declined"]);
    }
    const ended = lostItem();
    ended.state.status = "failed";
    await ended.relay(gone, "target_not_found");
    expect([ended.saved.item, ended.saved.receipt]).toStrictEqual([undefined, "declined"]);
  });

  it("only question availability can alternate between snapshots without invalidating approvals", async () => {
    let policy: unknown;
    const hashes = new Set<string>();
    const ctx = await session((sql, params) => {
      if (sql.startsWith("insert into public.policy_revisions")) {
        if (!Buffer.isBuffer(params[2])) expect.unreachable();
        policy = {
          policy_version: String(params[1]),
          hash: params[2].toString("hex"),
          rules: JSON.parse(String(params[4])),
        };
      }
      if (sql.includes("from public.policy_revisions") && policy) return [policy];
      if (sql.startsWith("insert into public.settings_snapshots")) {
        const saved: unknown = JSON.parse(String(params.at(-1)));
        if (!validateSettingsSnapshot(saved)) expect.unreachable();
        hashes.add(saved.policyHash);
      }
      return sql.startsWith("select") ? [] : [{}];
    });
    const base = resolveTestSettings({});
    const versions = [];
    for (const [effectSeq, tools] of [[], ["pipeline_ask"], [], ["pipeline_ask"], ["other"], []].entries()) {
      const snapshot = await recordSnapshot(
        ctx,
        { ...placement, effectSeq },
        { scope: { projectId: ctx.projectId }, applyPoint: "next_session" },
        () => ({
          ...base,
          values: {
            ...base.values,
            "session.tools": tools,
            "policy.hard_deny": tools.length ? [] : ["tool:pipeline_ask"],
          },
        }),
      );
      versions.push(snapshot.policyVersion);
    }
    expect(versions).toStrictEqual([1, 1, 1, 1, 2, 3]);
    if (hashes.size !== 2) expect.unreachable();
  });

  it("a service cannot drop either protection or omit a nonempty list", async () => {
    const prior = { "policy.hard_deny": ["tool:pipeline_ask", "other"], "policy.protected_paths": ["keep/**"] };
    const ctx = await session((sql) =>
      sql.includes("from public.settings_layers")
        ? [{ revision: "1", layer_values: prior, hash: digest(prior).slice(7) }]
        : sql.startsWith("select")
          ? []
          : [{}],
    );
    for (const values of [
      {},
      { "policy.hard_deny": prior["policy.hard_deny"] },
      { "policy.protected_paths": prior["policy.protected_paths"] },
      { ...prior, "policy.hard_deny": ["other"] },
      { ...prior, "policy.hard_deny": ["tool:pipeline_ask"] },
      { ...prior, "policy.protected_paths": ["else/**"] },
    ]) {
      await expect(
        recordSettingsLayer(ctx, placement, {
          layer: "project",
          subjectId: ctx.projectId,
          values,
          expectedRevision: 1,
          effectiveFrom: placement.resolvedAt,
        }),
      ).rejects.toThrow(/deny_entry_dropped/);
    }
  });

  // Why: setup is the one writer that may drop a denial without the owner's proof, so it can drop only what a setup added.
  it("a setup takes back only a named skill denial that a setup added and no file names", async () => {
    const prior = {
      "policy.hard_deny": ["skill:other", "skill:shipped", "tool:other"],
      "policy.protected_paths": ["skill:shipped"],
    };
    const ctx = await session((sql) =>
      sql.includes("jsonb_array_elements_text")
        ? [{ entry: "skill:other" }, { entry: "skill:shipped" }]
        : sql.includes("from public.settings_layers")
          ? [{ revision: "1", layer_values: prior, hash: digest(prior).slice(7) }]
          : sql.startsWith("select")
            ? []
            : [{}],
    );
    const left = { ...prior, "policy.hard_deny": ["skill:other", "tool:other"] };
    const write = (values: object, takenBack: string[], file: string[] = []) =>
      recordSettingsLayer(
        ctx,
        placement,
        {
          layer: "project",
          subjectId: ctx.projectId,
          values,
          expectedRevision: 1,
          effectiveFrom: placement.resolvedAt,
        },
        { file, added: [], takenBack },
      );
    for (const refused of [
      write(left, []),
      write(left, ["skill:shipped"], ["skill:shipped"]),
      write({ ...left, "policy.hard_deny": ["tool:other"] }, ["skill:shipped"]),
      write({ ...prior, "policy.hard_deny": ["skill:other", "skill:shipped"] }, ["tool:other"]),
      write({ ...left, "policy.protected_paths": [] }, ["skill:shipped"]),
    ])
      await expect(refused).rejects.toThrow(/deny_entry_dropped/);
    expect(await write(left, ["skill:shipped"])).toBe(2);
  });

  // A corrupt gap cannot silently renumber a helper.
  it("ordered delegation preserves its shape and rejects misplaced end rows", async () => {
    const { rows, read } = await delegationRows();
    rows.set(0, { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 });
    rows.set(1, { outcome: "failed" });
    const saved = await read();
    if (!(saved && !("indexed" in saved))) expect.unreachable();
    expect(saved.ends).toStrictEqual([{ outcome: "failed" }]);
    rows.set(3, { outcome: "skipped" });
    await expect(read()).rejects.toThrow(/Invalid delegation progress/);
  });

  it("the final requires a completed change on the current traversal", async () => {
    const { ctx, published, pass } = await delegationRows();
    const itemId = published.item_id;
    if (!validateItemId(itemId)) expect.unreachable();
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
    await expect(close()).rejects.toThrow(/No completed change/);
    pass.current = false;
    await expect(close()).rejects.toThrow(/stale_revision/);
  });

  // Why: a merge sent after the last look of an update could be cut off by its stop.
  it("holds a merge back once an update has begun", async () => {
    let updating = false;
    const ctx = await session(
      () => [],
      undefined,
      () => updating,
    );
    const held = () =>
      effectTransaction(
        ctx,
        "merge",
        () => expect.unreachable(),
        (draft) => draft.otherWrite(),
      );
    expect(await held()).toBe(false);
    updating = true;
    expect(await held()).toBe(true);
  });

  // A waiting ticket has no slot to list. Name the sibling that already holds this item's place.
  it("only an additional helper yields to another ticket, never its resident or a closing writer", async () => {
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
    let updating = false;
    const respond = (sql: string) => {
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
      if (sql.includes("public.admission_policy"))
        return [{ mode: "manual", max_open: 2, revision: 1, draining: false }];
      if (sql.includes("as competing"))
        return [{ request_id: "first", run_id: "sibling", ended: false, competing: true }];
      if (sql.startsWith("select p.* from public.capacity_pools")) return [pool];
      if (sql.includes("r.release_reason in")) return resident ? [{ run_id: runId }] : [];
      if (sql.includes("unnest($1::varchar[]) u(run_id)"))
        return [runId, "sibling"].map((id) => ({ run_id: id, item_id: "item" }));
      if (sql.includes("as account_busy")) return waiting ? [{ ...pool, account_busy: false }] : [];
      if (sql.includes("set reservation_id=")) return [{}];
      return [];
    };
    const ctx = await session(respond, undefined, () => updating);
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
    expect<unknown>(await admit()).toStrictEqual({ variant: "unavailable", reason: "no_slot", heldBy: ["sibling"] });
    if ((await admit("writer")).variant !== "granted") expect.unreachable();
    resident = true;
    if ((await admit()).variant !== "granted") expect.unreachable();
    resident = false;
    waiting = false;
    if ((await admit()).variant !== "granted") expect.unreachable();
    // Once an update has begun it only looks for agents that run already, so no other may start.
    updating = true;
    expect<unknown>(await admit("writer")).toStrictEqual({ variant: "unavailable", reason: "no_slot" });
    updating = false;
    if ((await admit("writer")).variant !== "granted") expect.unreachable();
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
