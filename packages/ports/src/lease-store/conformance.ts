import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  LeaseClaim,
  LeaseGrant,
  LeasePlan,
  LeaseState,
  LeaseStore,
  LeaseStoreContext,
  LeaseStoreError,
  LeaseStoreResult,
  LeaseStoreValues,
  LockedResources,
  QueuedClaim,
  RenewLeaseInput,
  RunFence,
  StoredLeaseRequest,
  TransitionLeaseInput,
  WaitForEdge,
} from "./index.ts";

export type LeaseStoreOperation = "plan" | "renew" | "transition";
export type LeaseStoreReplyTiming = "before_commit" | "after_commit";

export interface ConformanceLeaseStore<V extends LeaseStoreValues> {
  readonly store: LeaseStore<V>;
  readonly resetHook: V["hook"];
  disposition(requestId: string, variant: "held" | "queued" | "denied", grant?: LeaseGrant): V["disposition"];
  receipt(id: string): V["commandReceipt"];
  fact(id: string): V["ledgerFact"];
  outbox(id: string): V["outboxEntry"];
  setFence(ctx: LeaseStoreContext, fence: RunFence): Promise<void>;
  setWaitForEdges(ctx: LeaseStoreContext, edges: readonly WaitForEdge[]): Promise<void>;
  setNow(now: string): void;
  loseReply(operation: LeaseStoreOperation, timing: LeaseStoreReplyTiming): void;
  /** Read committed effects through the connector's backing store independently of its return values. */
  writes(ctx: LeaseStoreContext): Promise<{ receipts: number; facts: number; outbox: number }>;
}

export type OpenLeaseStore<V extends LeaseStoreValues> = () => Promise<ConformanceLeaseStore<V>>;

const PROJECT = { projectId: "project-a" };
const OTHER = { projectId: "project-b" };
const FENCE = { runId: "run-1", attemptId: "attempt-1", generation: 1 };
const START = "2026-01-01T00:00:00.000Z";
const BEFORE_EXPIRY = "2026-01-01T00:00:00.999Z";
const EXPIRY = "2026-01-01T00:00:01.000Z";
const FIRST_RENEWAL = "2026-01-01T00:00:02.000Z";
const SECOND_RENEWAL = "2026-01-01T00:00:03.000Z";
const OTHER_PRINCIPAL_RENEWAL = "2026-01-01T00:00:04.000Z";
const ATTEMPT = "10000000-0000-4000-8000-000000000001";
const NEXT_ATTEMPT = "10000000-0000-4000-8000-000000000002";
const DIGEST: `sha256:${string}` = `sha256:${"a".repeat(64)}`;
const OTHER_DIGEST: `sha256:${string}` = `sha256:${"b".repeat(64)}`;

function ok<T>(value: T): LeaseStoreResult<T> {
  return { ok: true, value };
}

function value<T>(result: LeaseStoreResult<T>): T {
  assert.ok(result.ok, result.ok ? undefined : `expected success, received ${result.error.kind}`);
  return result.value;
}

function refuses(result: LeaseStoreResult<unknown>, ...kinds: LeaseStoreError["kind"][]): void {
  assert.equal(result.ok, false);
  assert.ok(kinds.includes(result.error.kind), `expected ${kinds.join(" or ")}, received ${result.error.kind}`);
}

function claim(resourceIds: readonly string[], requestId = "request-1"): LeaseClaim {
  return {
    requestId,
    principalScopeId: "principal-1",
    itemId: "item-1",
    assignmentId: "assignment-1",
    runFence: FENCE,
    resourceIds,
    priority: 1,
    ttlMs: 1000,
    waitMode: "wait",
  };
}

function leaseId(input: LeaseClaim): string {
  return `lease-${input.requestId}`;
}

function request<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  input: LeaseClaim,
  variant: "held" | "queued" | "denied",
  firstGrant?: LeaseGrant,
): StoredLeaseRequest<V["disposition"]> {
  return {
    claim: input,
    inputDigest: input.resourceIds[0] === "a" ? DIGEST : OTHER_DIGEST,
    disposition: f.disposition(input.requestId, variant, firstGrant),
  };
}

function grants<V extends LeaseStoreValues>(
  input: LeaseClaim,
  snapshot: LockedResources<V>,
  slotIndex = 0,
  expiresAt = EXPIRY,
): LeaseGrant[] {
  const leaseGeneration = Math.max(...snapshot.resources.map((resource) => resource.nextGeneration));
  return input.resourceIds.map((resourceId) => ({
    resourceId,
    slotIndex,
    leaseId: leaseId(input),
    leaseGeneration,
    claim: input,
    accessHandleRef: `access-${input.requestId}`,
    expiresAt,
  }));
}

async function register<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  resourceId: string,
  ctx = PROJECT,
  capacity = 1,
  name = resourceId,
) {
  return f.store.registerResource(ctx, {
    resourceId,
    name,
    kind: "test",
    capacity,
    attributes: {},
    providerConnector: "test",
    hooks: { reset: f.resetHook },
  });
}

async function activate<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  resourceId: string,
  ctx = PROJECT,
  capacity = 1,
) {
  value(await register(f, resourceId, ctx, capacity));
  value(await f.store.updateResourceStatus(ctx, { resourceId, expectedStatus: "registering", status: "active" }));
}

function apply<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  input: LeaseClaim,
  decide: (snapshot: LockedResources<V>) => LeasePlan<V>,
  ctx = PROJECT,
) {
  return f.store.withLockedResources(
    ctx,
    {
      resourceIds: input.resourceIds,
      requestId: input.requestId,
      expectedRunFence: input.runFence,
    },
    (snapshot) => ok(decide(snapshot)),
  );
}

function grant<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  input: LeaseClaim,
  ctx = PROJECT,
  slot = 0,
  expiresAt = EXPIRY,
) {
  return apply(
    f,
    input,
    (snapshot) => {
      const members = grants(input, snapshot, slot, expiresAt);
      return {
        grants: members,
        requestDisposition: request(f, input, "held", members[0]),
        ledgerFacts: [],
        outboxEntries: [],
      };
    },
    ctx,
  );
}

async function checkLocked<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  resourceIds: readonly string[],
  check: (snapshot: LockedResources<V>) => void,
) {
  value(
    await f.store.withLockedResources(PROJECT, { resourceIds }, (snapshot) => {
      check(snapshot);
      return ok({ ledgerFacts: [], outboxEntries: [] });
    }),
  );
}

// A refused write must leave the original slot and its resource counter intact.
function checkOriginalSlot<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  state: LeaseState,
  id = "lease-request-1",
) {
  return checkLocked(f, ["a"], ({ resources, slots }) => {
    assert.equal(resources[0]?.nextGeneration, 2);
    assert.equal(slots.length, 1);
    assert.partialDeepStrictEqual(slots[0], {
      resourceId: "a",
      slotIndex: 0,
      leaseId: id,
      leaseGeneration: 1,
      state,
    });
    if (state === "held_by_run") assert.equal(slots[0]?.expiresAt, EXPIRY);
  });
}

function renewal<V extends LeaseStoreValues>(
  f: ConformanceLeaseStore<V>,
  heartbeatId = "heartbeat-1",
  newExpiresAt = FIRST_RENEWAL,
): RenewLeaseInput<V> {
  return {
    heartbeatId,
    newExpiresAt,
    inputDigest: heartbeatId === "heartbeat-1" ? DIGEST : OTHER_DIGEST,
    leaseId: "lease-request-1",
    leaseGeneration: 1,
    principalScopeId: "principal-1",
    expectedRunFence: FENCE,
    auditFact: f.fact(heartbeatId),
  };
}

function startReset<V extends LeaseStoreValues>(): TransitionLeaseInput<V> {
  return {
    leaseId: "lease-request-1",
    expectedGeneration: 1,
    expectedState: "release_pending",
    nextState: "resetting",
    patch: { resetAttemptId: ATTEMPT, resetClaimOwner: "worker-1", resetStartedAt: START, resetClaimExpiresAt: EXPIRY },
    auditFacts: [],
    outboxEntries: [],
  };
}

function completeReset<V extends LeaseStoreValues>() {
  return {
    leaseId: "lease-request-1",
    expectedGeneration: 1,
    expectedState: "resetting",
    expectedResetAttemptId: ATTEMPT,
    nextState: "available",
    patch: {},
    auditFacts: [],
    outboxEntries: [],
  } satisfies TransitionLeaseInput<V>;
}

async function held<V extends LeaseStoreValues>(f: ConformanceLeaseStore<V>): Promise<void> {
  await activate(f, "a");
  value(await grant(f, claim(["a"])));
}

function release<V extends LeaseStoreValues>(id = "lease-request-1", generation = 1) {
  return {
    leaseId: id,
    expectedGeneration: generation,
    expectedState: "held_by_run",
    nextState: "release_pending",
    patch: { releaseReason: "holder_released" },
    auditFacts: [],
    outboxEntries: [],
  } satisfies TransitionLeaseInput<V>;
}

async function resetting<V extends LeaseStoreValues>(f: ConformanceLeaseStore<V>): Promise<void> {
  await held(f);
  value(await f.store.transitionLease(PROJECT, release<V>()));
  value(await f.store.transitionLease(PROJECT, startReset<V>()));
}

function enqueue<V extends LeaseStoreValues>(f: ConformanceLeaseStore<V>, input: LeaseClaim) {
  return apply(f, input, (snapshot) => {
    assert.equal(snapshot.waitForEdges, undefined);
    return {
      enqueues: [input],
      requestDisposition: request(f, input, "queued"),
      ledgerFacts: [],
      outboxEntries: [],
    };
  });
}

function checkQueue(queue: readonly QueuedClaim[], ...waiting: LeaseClaim[]) {
  assert.deepEqual(
    queue.map(({ requestId, resourceId }) => [requestId, resourceId]).sort(),
    waiting.flatMap(({ requestId, resourceIds }) => resourceIds.map((id) => [requestId, id])).sort(),
  );
}

export function leaseStoreCases<V extends LeaseStoreValues>(open: OpenLeaseStore<V>) {
  const cases: { name: string; run: () => Promise<void> }[] = [];
  function add(name: string, run: (f: ConformanceLeaseStore<V>) => Promise<void>) {
    cases.push({
      name,
      async run() {
        const fixture = await open();
        fixture.setNow(START);
        await fixture.setFence(PROJECT, FENCE);
        await run(fixture);
      },
    });
  }

  // Why: callers depend on a store declaring both atomic bundles and fencing.
  add("declares atomic fenced transactions", async ({ store }) => {
    const caps = store.capabilities();
    assert.equal(caps.port, "lease-store");
    assert.ok(caps.connector.length > 0);
    assert.equal(caps.atomicMultiResource, true);
    assert.equal(caps.fenced, true);
  });

  // Why: the isolated backend must report its usable state before accepting requests.
  add("checks live health", async ({ store }) => {
    assert.deepEqual(await store.health(), { status: "ok" });
  });

  // Why: a live resource name is reserved until retirement and then may be reused.
  add("registers and retires a resource before reusing its name", async (f) => {
    await activate(f, "a");
    refuses(await register(f, "b", PROJECT, 1, "a"), "conflict");
    refuses(
      await f.store.updateResourceStatus(PROJECT, {
        resourceId: "a",
        expectedStatus: "registering",
        status: "retired",
      }),
      "invalid_state",
      "conflict",
    );
    const active = value(await f.store.getResource(PROJECT, "a"));
    assert.equal(active.status, "active");
    assert.equal(active.nextGeneration, 1);
    value(
      await f.store.updateResourceStatus(PROJECT, { resourceId: "a", expectedStatus: "active", status: "retired" }),
    );
    value(await register(f, "b", PROJECT, 1, "a"));
    assert.equal(value(await f.store.getResource(PROJECT, "a")).status, "retired");
  });

  // Why: competing calls at a capacity boundary may share no live slot.
  add("enforces slot capacity under racing grants", async (f) => {
    await activate(f, "a", PROJECT, 2);
    value(await grant(f, claim(["a"], "initial")));
    refuses(await grant(f, claim(["a"], "initial"), PROJECT, 1), "idempotency_conflict", "conflict", "invalid_state");
    await checkOriginalSlot(f, "held_by_run", "lease-initial");
    value(await f.store.renewLease(PROJECT, { ...renewal(f), leaseId: "lease-initial" }));
    const outcomes = await Promise.all([
      grant(f, claim(["a"], "first"), PROJECT, 1),
      grant(f, claim(["a"], "second"), PROJECT, 1),
    ]);
    assert.equal(outcomes.filter((result) => result.ok).length, 1);
    refuses(await grant(f, claim(["a"], "out-of-range"), PROJECT, 2), "invalid_state");
    await checkLocked(f, ["a"], ({ resources, slots }) => {
      assert.equal(resources[0]?.nextGeneration, 3);
      assert.deepEqual(slots.map((slot) => slot.slotIndex).sort(), [0, 1]);
    });
  });

  // Why: a failed member must leave every earlier member and transaction effect untouched.
  add("rolls back a rejected bundle", async (f) => {
    await activate(f, "a");
    await activate(f, "b");
    value(await grant(f, claim(["b"], "initial")));
    const input = claim(["a", "b"], "bundle");
    refuses(
      await f.store.withLockedResources(PROJECT, { resourceIds: input.resourceIds }, () => ({
        ok: false,
        error: { kind: "invalid_state" },
      })),
      "invalid_state",
    );
    const result = await apply(f, input, (snapshot) => {
      const members = grants(input, snapshot);
      return {
        grants: members,
        requestDisposition: request(f, input, "held", members[0]),
        commandReceipt: f.receipt("bundle"),
        ledgerFacts: [f.fact("bundle")],
        outboxEntries: [f.outbox("bundle")],
      };
    });
    refuses(result, "conflict", "invalid_state");
    await checkLocked(f, input.resourceIds, ({ resources, slots }) => {
      assert.equal(resources.find((row) => row.resourceId === "a")?.nextGeneration, 1);
      assert.equal(resources.find((row) => row.resourceId === "b")?.nextGeneration, 2);
      assert.equal(slots.length, 1);
      assert.partialDeepStrictEqual(slots[0], { leaseId: "lease-initial", resourceId: "b", state: "held_by_run" });
    });
    refuses(await f.store.getRequestDisposition(PROJECT, input.requestId), "not_found");
    assert.deepEqual(await f.writes(PROJECT), { receipts: 0, facts: 0, outbox: 0 });
  });

  // Why: the reverse-order contender must fail before entering the callback, while the sorted bundle holds both members.
  add("rejects reversed lock order when bundles contend", async (f) => {
    await activate(f, "a");
    await activate(f, "b");
    let called = false;
    const valid = claim(["a", "b"], "valid");
    const [sorted, reversed] = await Promise.all([
      grant(f, valid),
      f.store.withLockedResources(PROJECT, { resourceIds: ["b", "a"] }, () => {
        called = true;
        return ok({ ledgerFacts: [], outboxEntries: [] });
      }),
    ]);
    value(sorted);
    refuses(reversed, "invalid_state");
    assert.equal(called, false);
    await checkLocked(f, valid.resourceIds, ({ slots }) => {
      assert.deepEqual(slots.map((slot) => slot.resourceId).sort(), ["a", "b"]);
    });
  });

  // Why: a bundle must align every slot to the maximum next generation, then advance all resource counters.
  add("advances a shared bundle generation when resource counters differ", async (f) => {
    await resetting(f);
    value(await f.store.transitionLease(PROJECT, completeReset<V>()));
    await activate(f, "b");
    const input = claim(["a", "b"], "bundle");
    for (const [a, b] of [[1, 1], [2, 1], [2]] as const) {
      const result = await apply(f, input, (snapshot) => {
        const [first, second] = grants(input, snapshot);
        assert.ok(first && second);
        const members = [{ ...first, leaseGeneration: a }];
        if (b !== undefined) members.push({ ...second, leaseGeneration: b });
        return {
          grants: members,
          requestDisposition: request(f, input, "held", members[0]),
          ledgerFacts: [],
          outboxEntries: [],
        };
      });
      refuses(result, "invalid_state");
      refuses(await f.store.getRequestDisposition(PROJECT, input.requestId), "not_found");
    }
    value(await grant(f, input));
    const heartbeat = { ...renewal(f), leaseId: leaseId(input), leaseGeneration: 2 };
    for (const generation of [1, 3]) {
      refuses(await f.store.renewLease(PROJECT, { ...heartbeat, leaseGeneration: generation }), "attempt_superseded");
      refuses(await f.store.transitionLease(PROJECT, release<V>(leaseId(input), generation)), "attempt_superseded");
    }
    value(await f.store.renewLease(PROJECT, heartbeat));
    await checkLocked(f, input.resourceIds, ({ slots, resources }) => {
      assert.deepEqual(
        resources.map((row) => row.nextGeneration),
        [3, 3],
      );
      assert.deepEqual(
        slots.map((row) => row.leaseGeneration),
        [2, 2],
      );
      assert.deepEqual(
        slots.map((row) => row.expiresAt),
        [FIRST_RENEWAL, FIRST_RENEWAL],
      );
    });
    // Why: a single released member fences renewal of the whole bundle.
    value(await f.store.transitionLease(PROJECT, { ...release<V>(leaseId(input), 2), resourceId: "b" }));
    refuses(
      await f.store.renewLease(PROJECT, {
        ...renewal(f, "heartbeat-2", SECOND_RENEWAL),
        leaseId: heartbeat.leaseId,
        leaseGeneration: 2,
      }),
      "attempt_superseded",
      "invalid_state",
    );
    await checkLocked(f, input.resourceIds, ({ slots, resources }) => {
      assert.equal(slots.length, 2);
      const held = slots.find((row) => row.resourceId === "a");
      assert.equal(held?.state, "held_by_run");
      assert.equal(held.leaseId, heartbeat.leaseId);
      assert.equal(held.leaseGeneration, heartbeat.leaseGeneration);
      assert.equal(held.expiresAt, FIRST_RENEWAL);
      assert.equal(slots.find((row) => row.resourceId === "b")?.state, "release_pending");
      assert.deepEqual(
        resources.map((row) => row.nextGeneration),
        [3, 3],
      );
    });
    assert.deepEqual(await f.writes(PROJECT), { receipts: 1, facts: 1, outbox: 1 });
  });

  // Why: a lost grant reply may follow promotion, and the same request ID cannot acquire a disjoint resource.
  add("replays promotion and protects request identity across bundles", async (f) => {
    await activate(f, "a");
    await activate(f, "b");
    await activate(f, "c");
    const input = claim(["a", "b"]);
    const waiting = claim(input.resourceIds, "waiting");
    const rejected = claim(input.resourceIds, "rejected");
    const queued = request(f, input, "queued");
    const granted = request(f, input, "held", {
      claim: input,
      resourceId: "a",
      slotIndex: 0,
      leaseId: leaseId(input),
      leaseGeneration: 1,
      expiresAt: EXPIRY,
    });
    f.loseReply("plan", "before_commit");
    refuses(await enqueue(f, input), "io");
    refuses(await f.store.getRequestDisposition(PROJECT, input.requestId), "not_found");
    value(await enqueue(f, input));
    value(await enqueue(f, rejected));
    const denied = request(f, rejected, "denied");
    value(
      await apply(f, rejected, (snapshot) => {
        checkQueue(snapshot.queue, input, rejected);
        return { denials: [denied], ledgerFacts: [], outboxEntries: [] };
      }),
    );
    refuses(await grant(f, rejected), "idempotency_conflict", "conflict", "invalid_state");
    assert.deepEqual(value(await f.store.getRequestDisposition(PROJECT, rejected.requestId)), denied.disposition);
    await checkLocked(f, input.resourceIds, ({ slots, resources }) => {
      assert.deepEqual(slots, []);
      assert.deepEqual(
        resources.map((row) => row.nextGeneration),
        [1, 1],
      );
    });
    value(await enqueue(f, waiting));
    f.loseReply("plan", "after_commit");
    refuses(
      await apply(f, input, (snapshot) => {
        assert.deepEqual(snapshot.request, queued);
        checkQueue(snapshot.queue, input, waiting);
        return {
          grants: grants(input, snapshot),
          requestDisposition: granted,
          commandReceipt: f.receipt("promotion"),
          ledgerFacts: [f.fact("promotion")],
          outboxEntries: [f.outbox("promotion")],
        };
      }),
      "io",
    );
    value(
      await apply(f, input, (snapshot) => {
        assert.deepEqual(snapshot.request, granted);
        checkQueue(snapshot.queue, waiting);
        assert.equal(snapshot.slots.length, 2);
        return { ledgerFacts: [], outboxEntries: [] };
      }),
    );
    assert.deepEqual(value(await f.store.getRequestDisposition(PROJECT, input.requestId)), granted.disposition);
    refuses(await grant(f, claim(["c"])), "idempotency_conflict");
    assert.equal(value(await f.store.getResource(PROJECT, "c")).nextGeneration, 1);
    assert.deepEqual(await f.writes(PROJECT), { receipts: 1, facts: 1, outbox: 1 });
  });

  // Why: a stale claimant and the current project wait graph must be visible to the locked decision.
  add("loads current queue fences and the requested project wait graph", async (f) => {
    await activate(f, "a");
    await activate(f, "b");
    const input = claim(["a", "b"]);
    const waiting = claim(input.resourceIds, "waiting");
    value(await enqueue(f, input));
    value(await enqueue(f, waiting));
    const edges = [{ waiter: "item-1", waitsOn: "resource-1" }];
    await f.setWaitForEdges(PROJECT, edges);
    await f.setWaitForEdges(OTHER, [{ waiter: "foreign-item", waitsOn: "foreign-resource" }]);
    await f.setFence(PROJECT, { ...FENCE, generation: 2 });
    const canceled = request(f, input, "denied");
    const due = value(await f.store.scanSweepCandidates(PROJECT, { now: START, renewMarginMs: 0 }));
    checkQueue(due.staleQueueClaims, input, waiting);
    value(
      await f.store.withLockedResources(
        PROJECT,
        { resourceIds: input.resourceIds, includeWaitGraph: true },
        (snapshot) => {
          assert.deepEqual(snapshot.waitForEdges, edges);
          checkQueue(snapshot.queue, input, waiting);
          assert.ok(snapshot.queue.every(({ fenceCurrent }) => !fenceCurrent));
          return ok({ cancellations: [canceled], ledgerFacts: [], outboxEntries: [] });
        },
      ),
    );
    assert.deepEqual(value(await f.store.getRequestDisposition(PROJECT, input.requestId)), canceled.disposition);
    const after = value(await f.store.scanSweepCandidates(PROJECT, { now: START, renewMarginMs: 0 }));
    checkQueue(after.staleQueueClaims, waiting);
  });

  // Why: an exact expiry is due for sweeping and a fresh heartbeat must never revive that lease.
  add("sweeps and refuses renewal at expiry", async (f) => {
    await held(f);
    const before = value(await f.store.scanSweepCandidates(PROJECT, { now: BEFORE_EXPIRY, renewMarginMs: 0 }));
    assert.equal(before.expiredRunLeases.length, 0);
    f.setNow(EXPIRY);
    const due = value(await f.store.scanSweepCandidates(PROJECT, { now: EXPIRY, renewMarginMs: 0 }));
    assert.deepEqual(
      due.expiredRunLeases.map((row) => row.leaseId),
      ["lease-request-1"],
    );
    refuses(await f.store.renewLease(PROJECT, renewal(f)), "attempt_superseded", "invalid_state");
    await checkOriginalSlot(f, "held_by_run");
    assert.deepEqual(await f.writes(PROJECT), { receipts: 0, facts: 0, outbox: 0 });
  });

  // Why: verification renewal may happen before the hold deadline, while the exact deadline requires release.
  add("separates verification renewal from the exact hold deadline", async (f) => {
    await held(f);
    value(
      await f.store.transitionLease(PROJECT, {
        leaseId: "lease-request-1",
        expectedState: "held_by_run",
        expectedGeneration: 1,
        nextState: "held_for_verification",
        patch: { holderKind: "workflow", verificationRef: "verification-1", holdDeadline: FIRST_RENEWAL },
        auditFacts: [],
        outboxEntries: [],
      }),
    );
    refuses(await grant(f, claim(["a"], "other")), "conflict", "invalid_state");
    await checkOriginalSlot(f, "held_for_verification");
    const renew = value(await f.store.scanSweepCandidates(PROJECT, { now: BEFORE_EXPIRY, renewMarginMs: 1 }));
    assert.equal(renew.dueVerificationRenewals.length, 1);
    assert.equal(renew.expiredVerificationHolds.length, 0);
    const expired = value(await f.store.scanSweepCandidates(PROJECT, { now: FIRST_RENEWAL, renewMarginMs: 1 }));
    assert.equal(expired.dueVerificationRenewals.length, 0);
    assert.equal(expired.expiredVerificationHolds.length, 1);
  });

  // Why: a current lease generation cannot authorize a stale run, and the callback must not run under a stale fence.
  add("fences both acquisition and renewal under stale attempts", async (f) => {
    await held(f);
    await f.setFence(PROJECT, { ...FENCE, attemptId: "attempt-2", generation: 2 });
    let called = false;
    refuses(
      await apply(f, claim(["a"], "other"), () => {
        called = true;
        return { ledgerFacts: [], outboxEntries: [] };
      }),
      "attempt_superseded",
    );
    assert.equal(called, false);
    refuses(await f.store.renewLease(PROJECT, renewal(f)), "attempt_superseded");
    const due = value(await f.store.scanSweepCandidates(PROJECT, { now: START, renewMarginMs: 0 }));
    assert.deepEqual(
      due.fencedRunLeases.map((row) => row.leaseId),
      ["lease-request-1"],
    );
  });

  // Why: retries replay old results even after a later renewal and fence change, while changed data conflicts.
  add("replays old heartbeats before checking fences and rejects a different digest", async (f) => {
    await held(f);
    f.setNow(BEFORE_EXPIRY);
    const first = renewal(f);
    refuses(
      await f.store.renewLease(PROJECT, { ...first, leaseGeneration: first.leaseGeneration + 1 }),
      "attempt_superseded",
    );
    const firstStatus = value(await f.store.renewLease(PROJECT, first));
    assert.equal(firstStatus.expiresAt, FIRST_RENEWAL);
    const second = value(await f.store.renewLease(PROJECT, renewal(f, "heartbeat-2", SECOND_RENEWAL)));
    assert.equal(second.expiresAt, SECOND_RENEWAL);
    const otherPrincipal = value(
      await f.store.renewLease(PROJECT, {
        ...first,
        principalScopeId: "principal-2",
        inputDigest: OTHER_DIGEST,
        newExpiresAt: OTHER_PRINCIPAL_RENEWAL,
      }),
    );
    assert.equal(otherPrincipal.expiresAt, OTHER_PRINCIPAL_RENEWAL);
    await f.setFence(PROJECT, { ...FENCE, generation: 2 });
    f.setNow(OTHER_PRINCIPAL_RENEWAL);
    assert.deepEqual(value(await f.store.renewLease(PROJECT, first)), firstStatus);
    refuses(await f.store.renewLease(PROJECT, { ...first, inputDigest: OTHER_DIGEST }), "idempotency_conflict");
    assert.deepEqual(value(await f.store.listLeases(PROJECT)), [otherPrincipal]);
    assert.deepEqual(await f.writes(PROJECT), { receipts: 3, facts: 3, outbox: 3 });
  });

  // Why: a failure reply does not tell the caller whether renewal or its audit committed.
  add("recovers a renewal with a lost reply on either side of commit", async (f) => {
    await held(f);
    const input = renewal(f);
    f.loseReply("renew", "before_commit");
    refuses(await f.store.renewLease(PROJECT, input), "io");
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.expiresAt, EXPIRY);
    assert.deepEqual(await f.writes(PROJECT), { receipts: 0, facts: 0, outbox: 0 });
    f.loseReply("renew", "after_commit");
    refuses(await f.store.renewLease(PROJECT, input), "io");
    assert.equal(value(await f.store.renewLease(PROJECT, input)).expiresAt, FIRST_RENEWAL);
    assert.deepEqual(await f.writes(PROJECT), { receipts: 1, facts: 1, outbox: 1 });
  });

  // Why: stale worker completions must lose for every part of the compare-and-set.
  add("fences lease transitions by state, generation, and reset attempt", async (f) => {
    await held(f);
    value(await f.store.transitionLease(PROJECT, release<V>()));
    refuses(await grant(f, claim(["a"], "pending")), "conflict", "invalid_state");
    await checkOriginalSlot(f, "release_pending");
    const sweep = value(await f.store.scanSweepCandidates(PROJECT, { now: START, renewMarginMs: 0 }));
    assert.deepEqual(
      sweep.pendingResets.map((slot) => slot.leaseId),
      ["lease-request-1"],
    );
    value(await f.store.transitionLease(PROJECT, startReset<V>()));
    refuses(await grant(f, claim(["a"], "resetting")), "conflict", "invalid_state");
    await checkOriginalSlot(f, "resetting");
    const completion = completeReset<V>();
    for (const invalid of [
      { ...completion, expectedGeneration: 2 },
      { ...completion, expectedResetAttemptId: NEXT_ATTEMPT },
      startReset<V>(),
    ]) {
      refuses(await f.store.transitionLease(PROJECT, invalid), "attempt_superseded");
    }
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.state, "resetting");
    value(await f.store.transitionLease(PROJECT, completion));
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.state, "available");
  });

  // Why: aborting a reset claim at its deadline may change its state but cannot free its slot.
  add("keeps quarantined slots occupied at the reset claim deadline", async (f) => {
    await resetting(f);
    const before = value(await f.store.scanSweepCandidates(PROJECT, { now: BEFORE_EXPIRY, renewMarginMs: 0 }));
    assert.equal(before.expiredResetClaims.length, 0);
    const due = value(await f.store.scanSweepCandidates(PROJECT, { now: EXPIRY, renewMarginMs: 0 }));
    assert.deepEqual(
      due.expiredResetClaims.map((row) => row.resetAttemptId),
      [ATTEMPT],
    );
    f.setNow(EXPIRY);
    value(
      await f.store.transitionLease(PROJECT, {
        ...completeReset<V>(),
        nextState: "quarantined",
        patch: { failureReason: "reset_claim_expired_ambiguous" },
      }),
    );
    refuses(await grant(f, claim(["a"], "other"), PROJECT, 0, FIRST_RENEWAL), "conflict", "invalid_state");
    await checkOriginalSlot(f, "quarantined");
    refuses(await f.store.transitionLease(PROJECT, completeReset<V>()), "attempt_superseded");
    value(
      await f.store.transitionLease(PROJECT, {
        leaseId: "lease-request-1",
        expectedState: "quarantined",
        expectedGeneration: 1,
        nextState: "resetting",
        bumpGeneration: true,
        patch: {
          resetAttemptId: NEXT_ATTEMPT,
          resetClaimOwner: "worker-2",
          resetStartedAt: EXPIRY,
          resetClaimExpiresAt: FIRST_RENEWAL,
        },
        auditFacts: [],
        outboxEntries: [],
      }),
    );
    const restarted = value(await f.store.listLeases(PROJECT))[0];
    assert.ok(restarted);
    assert.equal(restarted.state, "resetting");
    assert.ok(restarted.leaseGeneration > 1);
    const next = value(await f.store.getResource(PROJECT, "a")).nextGeneration;
    assert.ok(next > restarted.leaseGeneration);
    const current = {
      ...completeReset<V>(),
      expectedGeneration: restarted.leaseGeneration,
      expectedResetAttemptId: NEXT_ATTEMPT,
    };
    for (const expectedGeneration of [current.expectedGeneration - 1, current.expectedGeneration + 1]) {
      refuses(await f.store.transitionLease(PROJECT, { ...current, expectedGeneration }), "attempt_superseded");
    }
    value(await f.store.transitionLease(PROJECT, current));
    const replacement = claim(["a"], "replacement");
    value(await grant(f, replacement, PROJECT, 0, FIRST_RENEWAL));
    await checkLocked(f, replacement.resourceIds, ({ slots }) => {
      const holder = slots.find((slot) => slot.leaseId === leaseId(replacement));
      assert.equal(holder?.state, "held_by_run");
      assert.equal(holder.leaseGeneration, next);
    });
  });

  // Why: effects from a fenced transition must be visible together after a lost commit reply.
  add("commits transition effects together despite a lost reply", async (f) => {
    await resetting(f);
    const input = {
      ...completeReset<V>(),
      commandReceipt: f.receipt("reset"),
      auditFacts: [f.fact("reset")],
      outboxEntries: [f.outbox("reset")],
    };
    f.loseReply("transition", "before_commit");
    refuses(await f.store.transitionLease(PROJECT, input), "io");
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.state, "resetting");
    assert.deepEqual(await f.writes(PROJECT), { receipts: 0, facts: 0, outbox: 0 });
    f.loseReply("transition", "after_commit");
    refuses(await f.store.transitionLease(PROJECT, input), "io");
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.state, "available");
    refuses(await f.store.transitionLease(PROJECT, input), "attempt_superseded");
    assert.deepEqual(await f.writes(PROJECT), { receipts: 1, facts: 1, outbox: 1 });
  });

  // Why: a foreign ID should look missing, and identical keys can be used independently across tenants.
  add("isolates two projects through reads, fences, grants and renewal receipts", async (f) => {
    await held(f);
    refuses(await f.store.getResource(OTHER, "a"), "not_found");
    refuses(await f.store.getRequestDisposition(OTHER, "request-1"), "not_found");
    assert.deepEqual(value(await f.store.listLeases(OTHER)), []);
    assert.deepEqual(value(await f.store.listResources(OTHER)), []);
    const waiting = claim(["a"], "waiting");
    value(await enqueue(f, waiting));
    const sweep = { now: EXPIRY, renewMarginMs: 0 };
    assert.equal(value(await f.store.scanSweepCandidates(PROJECT, sweep)).expiredRunLeases.length, 1);
    for (const rows of Object.values(value(await f.store.scanSweepCandidates(OTHER, sweep))))
      assert.deepEqual(rows, []);
    refuses(
      await f.store.updateResourceStatus(OTHER, { resourceId: "a", expectedStatus: "active", status: "draining" }),
      "not_found",
    );
    assert.equal(value(await f.store.getResource(PROJECT, "a")).status, "active");
    refuses(await f.store.transitionLease(OTHER, release<V>()), "attempt_superseded", "not_found");
    await checkOriginalSlot(f, "held_by_run");
    await f.setFence(OTHER, FENCE);
    refuses(await f.store.renewLease(OTHER, renewal(f)), "attempt_superseded", "not_found");
    await checkOriginalSlot(f, "held_by_run");
    assert.deepEqual(value(await f.store.listLeases(OTHER)), []);
    assert.deepEqual(await f.writes(OTHER), { receipts: 0, facts: 0, outbox: 0 });
    assert.deepEqual(await f.writes(PROJECT), { receipts: 0, facts: 0, outbox: 0 });
    await activate(f, "a", OTHER);
    value(
      await apply(
        f,
        waiting,
        (snapshot) => {
          assert.deepEqual(snapshot.slots, []);
          assert.deepEqual(snapshot.queue, []);
          assert.equal(snapshot.request, undefined);
          return { ledgerFacts: [], outboxEntries: [] };
        },
        OTHER,
      ),
    );
    value(await grant(f, claim(["a"]), OTHER));
    value(await f.store.renewLease(PROJECT, renewal(f)));
    value(await f.store.renewLease(OTHER, renewal(f, "heartbeat-1", SECOND_RENEWAL)));
    assert.equal(value(await f.store.listLeases(PROJECT))[0]?.expiresAt, FIRST_RENEWAL);
    assert.equal(value(await f.store.listLeases(OTHER))[0]?.expiresAt, SECOND_RENEWAL);
    assert.deepEqual(await f.writes(OTHER), { receipts: 1, facts: 1, outbox: 1 });
  });

  return cases;
}

export function leaseStoreConformance<V extends LeaseStoreValues>(label: string, open: OpenLeaseStore<V>): void {
  describe(`lease-store conformance: ${label}`, () => {
    for (const { name, run } of leaseStoreCases(open)) test(name, run);
  });
}
