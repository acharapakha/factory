import assert from "node:assert/strict";
import { test } from "node:test";
import * as leases from "../src/index.ts";

const resourceId = "staging";
const registering: leases.ResourceState = { tag: "registering", resourceId };
function step(s: leases.ResourceState, e: leases.ResourceEvent) {
  const result = leases.resourceTransition(s, e);
  assert.ok(result.ok, e.type);
  return result.value;
}

// Why: late setup or health results must never put a retired resource back into service.
test("a retired resource refuses every event", () => {
  const state = { tag: "retired", resourceId } as const;
  const events: readonly leases.ResourceEvent[] = [
    { type: "setup_succeeded", executionSite: "control" },
    { type: "setup_failed" },
    { type: "health_failed" },
    { type: "health_restored" },
    { type: "retire_requested", activeLeaseCount: 0 },
    { type: "last_lease_cleared", activeLeaseCount: 0 },
  ];
  for (const event of events) {
    assert.deepEqual(leases.resourceTransition(state, event), {
      ok: false,
      error: { rejected: "invalid_transition", state, event },
    });
  }
});

// Why: only control-side setup lets a resource serve requests, and health recovery immediately reconsiders its waiters.
test("checks setup location and promotes waiters on health recovery", () => {
  assert.equal(leases.resourceTransition(registering, { type: "setup_succeeded", executionSite: "host" }).ok, false);
  assert.equal(step(registering, { type: "setup_failed" }).state.tag, "registration_failed");
  const active = step(registering, { type: "setup_succeeded", executionSite: "control" }).state;
  const unhealthy = step(active, { type: "health_failed" });
  assert.deepEqual(unhealthy.effects, [{ kind: "record_fact", fact: "resource_health_changed" }]);
  assert.deepEqual(step(unhealthy.state, { type: "health_restored" }), {
    state: active,
    effects: [
      { kind: "record_fact", fact: "resource_health_changed" },
      { kind: "promote_next_waiter", resourceId },
    ],
  });
});

// Why: retirement wakes stranded waiters immediately and tears down only after every lease clears.
test("drains busy resources and retires empty resources", () => {
  const retire = { type: "retire_requested", activeLeaseCount: 0 } as const;
  for (const tag of ["active", "unhealthy"] as const) {
    const state = { tag, resourceId };
    const drained = step(state, { ...retire, activeLeaseCount: 1 });
    assert.equal(drained.state.tag, "draining");
    assert.deepEqual(drained.effects, [
      { kind: "drain_queue_and_signal_denied", resourceId, reasonCode: "resource_retired" },
      { kind: "record_fact", fact: "resource_draining" },
    ]);
    assert.equal(leases.resourceTransition(state, { ...retire, activeLeaseCount: -1 }).ok, false);
    assert.equal(
      leases.resourceTransition(drained.state, { type: "last_lease_cleared", activeLeaseCount: 1 }).ok,
      false,
    );
    const retired = step(drained.state, { type: "last_lease_cleared", activeLeaseCount: 0 });
    assert.equal(retired.state.tag, "retired");
    assert.deepEqual(
      retired.effects.map((e) => e.kind),
      ["run_teardown_hook", "record_fact"],
    );
    assert.deepEqual(step(state, retire).effects, [drained.effects[0], ...retired.effects]);
  }
});
