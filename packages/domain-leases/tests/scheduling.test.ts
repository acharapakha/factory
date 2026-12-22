import assert from "node:assert/strict";
import { test } from "node:test";
import * as leases from "../src/index.ts";

const policy = { agingIntervalMs: 60_000, agingBoost: 10, headOfLineReserveMs: 300_000 };
const waiter = (requestId: string, queueSeq: number, resourceIds: readonly string[], priority = 0, enqueuedAt = 0) => ({
  requestId,
  queueSeq,
  resourceIds,
  priority,
  enqueuedAt,
});

// Why: all bundle callers must take the same lock order and malformed bundles must take no locks.
test("orders a new copy of unique resource IDs by code unit", () => {
  const ids = ["z", "a", "Z"];
  assert.deepEqual(leases.acquisitionOrder(ids), { ok: true, value: ["Z", "a", "z"] });
  assert.deepEqual(ids, ["z", "a", "Z"]);
  const sparse: string[] = [];
  sparse.length = 1;
  for (const invalid of [[], ["a", "a"], [""], sparse]) assert.equal(leases.acquisitionOrder(invalid).ok, false);
});

// Why: an older request earns priority, ties retain FIFO and sequence, and capacity cannot be overbooked.
test("uses capped aging, FIFO and queue sequence when granting", () => {
  const waiters = [
    waiter("new", 1, ["a"], 1000, 60_000),
    waiter("later", 3, ["a"], 980),
    waiter("first", 2, ["a"], 980),
  ];
  const freeSlots = new Map([["a", 2]]);
  assert.deepEqual(leases.DEFAULT_LEASE_POLICY, policy);
  assert.deepEqual(leases.selectNextGrant({ waiters, freeSlots }, 120_000, policy), {
    ok: true,
    value: [waiters[2], waiters[1]],
  });
  assert.equal(freeSlots.get("a"), 2);
});

// Why: without aging, new high-priority requests can starve an older waiter indefinitely.
test("refuses a policy that disables aging", () => {
  const now = 10_000_000;
  const waiters = [waiter("old", 1, ["a"]), waiter("new", 2, ["a"], 10, now)];
  const freeSlots = new Map([["a", 1]]);
  for (const config of [
    { ...policy, agingIntervalMs: 0 },
    { ...policy, agingBoost: 0 },
  ]) {
    assert.deepEqual(leases.selectNextGrant({ waiters, freeSlots }, now, config), {
      ok: false,
      error: "invalid_request",
    });
  }
});

// Why: a blocked bundle consumes zero slots but reserves its resources at the threshold so single requests cannot starve it.
test("reserves a blocked bundle at the deadline and grants disjoint requests", () => {
  const waiters = [
    waiter("bundle", 1, ["b", "a"], 30),
    waiter("single", 2, ["a"], 0, 299_999),
    waiter("disjoint", 3, ["c"], 0, 299_999),
  ];
  const freeSlots = new Map([
    ["a", 1],
    ["b", 0],
    ["c", 1],
  ]);
  assert.deepEqual(leases.selectNextGrant({ waiters, freeSlots }, 299_999, policy), {
    ok: true,
    value: waiters.slice(1),
  });
  assert.deepEqual(leases.selectNextGrant({ waiters, freeSlots }, 300_000, policy), {
    ok: true,
    value: waiters.slice(2),
  });
  assert.equal(leases.selectNextGrant({ waiters, freeSlots: new Map([["a", 1]]) }, 300_000, policy).ok, false);
});
