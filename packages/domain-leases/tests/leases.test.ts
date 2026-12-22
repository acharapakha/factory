import assert from "node:assert/strict";
import { test } from "node:test";
import * as leases from "../src/index.ts";
import { assignmentId, attemptId, itemId, runId } from "./ids.ts";

const slot = { leaseId: "lease-1", resourceId: "staging", slotIndex: 0, leaseGeneration: 7 };
const run: leases.LeaseState = {
  ...slot,
  tag: "held_by_run",
  ttlMs: 200,
  expiresAt: 300,
  holder: {
    kind: "run",
    runId: runId("run-1"),
    attemptId: attemptId("attempt-1"),
    fenceGeneration: 2,
    itemId: itemId("item-1"),
    assignmentId: assignmentId("assignment-1"),
  },
};
const enter = {
  type: "run_enters_wait",
  now: 150,
  stageDeclaresHold: true,
  verificationRef: "step-1",
  maxWaitHoldMs: 250,
} as const;
const reset = {
  type: "reset_started",
  leaseGeneration: slot.leaseGeneration,
  resetAttemptId: "cb363fff-f217-4c62-9dbc-c62f8b20499f",
  resetClaimOwner: "worker-1",
  now: 300,
  claimExpiresAt: 500,
} as const;
const verified = {
  type: "reset_verified",
  leaseGeneration: 7,
  resetAttemptId: reset.resetAttemptId,
  accessRevoked: true,
  enforcedMinGeneration: 8,
  now: 400,
} as const;
const owner = {
  actor: { kind: "human", actorId: "owner-1", instanceId: "instance-1" },
  ownerAuthorized: true,
  citationRef: "decision-1",
} as const;

function step(s: leases.LeaseState, e: leases.LeaseEvent) {
  const result = leases.leaseTransition(s, e);
  assert.ok(result.ok, e.type);
  return result.value;
}

function refuses(s: leases.LeaseState, e: leases.LeaseEvent) {
  assert.deepEqual(leases.leaseTransition(s, e), {
    ok: false,
    error: { rejected: "invalid_transition", state: s, event: e },
  });
}

// Why: a wait releases access unless a declared verification step can take over with a bounded deadline.
test("transfers only an explicit bounded hold and releases a regular wait", () => {
  const hold = step(run, enter);
  assert.deepEqual(hold.state, {
    ...slot,
    tag: "held_for_verification",
    ttlMs: 200,
    expiresAt: 300,
    holdDeadline: 400,
    holder: {
      kind: "workflow",
      itemId: run.holder.itemId,
      assignmentId: run.holder.assignmentId,
      verificationRef: "step-1",
    },
  });
  assert.deepEqual(hold.effects, [{ kind: "record_fact", fact: "verification_hold_started" }]);
  assert.deepEqual(
    step(run, { type: "run_enters_wait", stageDeclaresHold: false }).effects.map((e) => e.kind),
    ["revoke_holder_access", "record_fact", "schedule_reset"],
  );
  refuses(run, { ...enter, maxWaitHoldMs: 0 });
});

// Why: a stale release or heartbeat must never mutate the current holder, including at the TTL boundary.
test("fences renewal and release by lease generation and rejects expired renewal", () => {
  const renew = { type: "lease_renewed", leaseGeneration: 7, now: 299, newExpiresAt: 499 } as const;
  const renewed = step(run, renew).state;
  assert.ok(renewed.tag === "held_by_run");
  assert.equal(renewed.expiresAt, 499);
  refuses(run, { ...renew, leaseGeneration: 6 });
  refuses(run, { ...renew, now: 300 });
  const release = { type: "holder_released", leaseGeneration: 7 } as const;
  refuses(run, { ...release, leaseGeneration: 6 });
  assert.equal(step(run, release).state.tag, "release_pending");
});

// Why: an expiry fences the old holder exactly at its deadline, and a hold renewal cannot exceed its limit.
test("expires run leases and caps verification renewal", () => {
  assert.deepEqual(leases.expiryTransition(run, 299), { ok: true, value: null });
  const expired = leases.expiryTransition(run, 300);
  assert.ok(expired.ok && expired.value);
  assert.equal(expired.value.state.tag, "release_pending");
  assert.deepEqual(
    expired.value.effects.map((e) => e.kind),
    ["bump_resource_fence", "revoke_holder_access", "record_fact", "schedule_reset"],
  );
  refuses(run, { type: "lease_expired", now: 299 });
  const hold = step(run, enter).state;
  refuses(hold, { type: "renew_due", now: 50 });
  const renewed = step(hold, { type: "renew_due", now: 350 }).state;
  assert.ok(renewed.tag === "held_for_verification");
  assert.equal(renewed.expiresAt, 400);
  refuses(hold, { type: "renew_due", now: 400 });
  const due = leases.expiryTransition(hold, 400);
  assert.ok(due.ok && due.value);
  assert.equal(due.value.state.tag, "release_pending");
  assert.equal(leases.expiryTransition(run, NaN).ok, false);
});

// Why: only a cited human owner's bounded extension of this expired hold can restore access.
test("extends an expired verification hold with a fresh generation", () => {
  const hold = step(run, enter).state;
  const pending = step(hold, { type: "hold_deadline", now: 400 }).state;
  const extension = {
    ...owner,
    type: "extension_authorized",
    now: 410,
    newHoldDeadline: 660,
    maxWaitHoldMs: 250,
    leaseGeneration: 8,
  } as const;
  const restored = step(pending, extension);
  assert.equal(restored.state.tag, "held_for_verification");
  assert.equal(restored.state.leaseGeneration, 8);
  assert.deepEqual(
    restored.effects.map((e) => e.kind),
    ["bump_resource_fence", "issue_workflow_access", "record_fact"],
  );
  refuses(pending, { ...extension, ownerAuthorized: false });
  refuses(pending, { ...extension, actor: { ...owner.actor, kind: "run" } });
  refuses(pending, { ...extension, citationRef: "" });
  refuses(pending, { ...extension, newHoldDeadline: 661 });
  refuses(pending, { ...extension, newHoldDeadline: 410 });
  refuses(step(hold, { type: "verification_done" }).state, extension);
  assert.ok(pending.tag === "release_pending" && pending.releaseReason === "hold_deadline");
  refuses({ ...pending, ttlMs: 0 }, extension);
  refuses({ ...pending, previousHoldDeadline: -1 }, extension);
});

// Why: a backdated claim could already be expired when the hold ends.
test("a reset cannot start before the expired hold's deadline", () => {
  const hold = step(run, enter).state;
  const pending = step(hold, { type: "hold_deadline", now: 400 }).state;
  refuses(pending, { ...reset, now: 100, claimExpiresAt: 200 });
  assert.equal(step(pending, { ...reset, now: 400 }).state.tag, "resetting");
});

// Why: a delayed expiry sweep can observe a time later than the deadline itself.
test("a reset cannot predate the sweep that observed expiry", () => {
  for (const held of [run, step(run, enter).state]) {
    const expired = leases.expiryTransition(held, 450);
    assert.ok(expired.ok && expired.value);
    refuses(expired.value.state, { ...reset, now: 449 });
    assert.equal(step(expired.value.state, { ...reset, now: 450 }).state.tag, "resetting");
  }
});

// Why: a slot must keep its next waiter blocked until this exact attempt resets and revokes older access.
test("fences reset completion and promotes a waiter only after verified reset", () => {
  const pending = step(run, { type: "holder_fenced" }).state;
  refuses(pending, { ...reset, leaseGeneration: 6 });
  const claimed = step(pending, reset);
  assert.deepEqual(claimed.effects, [{ kind: "run_fenced_reset", ...slot, resetAttemptId: reset.resetAttemptId }]);
  refuses(claimed.state, reset);
  refuses(claimed.state, { ...verified, resetAttemptId: "849141f0-075d-42c5-8870-878709344aa0" });
  refuses(claimed.state, { ...verified, leaseGeneration: 6 });
  refuses(claimed.state, { ...verified, accessRevoked: false });
  refuses(claimed.state, { ...verified, enforcedMinGeneration: 7 });
  const available = step(claimed.state, verified);
  assert.equal(available.state.tag, "available");
  assert.deepEqual(available.effects, [
    { kind: "record_fact", fact: "lease_reset_verified" },
    { kind: "promote_next_waiter", resourceId: slot.resourceId },
  ]);
  refuses(available.state, verified);
});

// Why: a late success cannot free the slot and an unrelated failure cannot quarantine it.
test("refuses expired reset verification and stale reset failures", () => {
  const claimed = step(step(run, { type: "run_ended" }).state, reset).state;
  refuses(claimed, { ...verified, now: reset.claimExpiresAt });
  refuses(claimed, { ...verified, now: reset.claimExpiresAt + 1 });
  const failed = {
    type: "reset_failed",
    reason: "reset_failed",
    now: 400,
    leaseGeneration: slot.leaseGeneration,
    resetAttemptId: reset.resetAttemptId,
  } as const;
  refuses(claimed, { ...failed, leaseGeneration: 6 });
  refuses(claimed, { ...failed, resetAttemptId: "849141f0-075d-42c5-8870-878709344aa0" });
  assert.equal(step(claimed, failed).state.tag, "quarantined");
});

// Why: an ambiguous reset is quarantined and only a fresh, human-authorized reset can clear it.
test("quarantines an expired claim and fences a forced reset", () => {
  const claimed = step(step(run, { type: "run_ended" }).state, reset).state;
  const expired = leases.expiryTransition(claimed, 500);
  assert.ok(expired.ok && expired.value && expired.value.state.tag === "quarantined");
  assert.equal(expired.value.state.failureReason, "reset_claim_expired_ambiguous");
  const force = {
    ...owner,
    ...reset,
    type: "force_release",
    resetAttemptId: "849141f0-075d-42c5-8870-878709344aa0",
    now: 501,
    claimExpiresAt: 701,
    leaseGeneration: 8,
    reason: "incident_recovery",
  } as const;
  refuses(claimed, force);
  refuses(expired.value.state, { ...force, ownerAuthorized: false });
  refuses(expired.value.state, { ...force, resetAttemptId: reset.resetAttemptId });
  refuses(expired.value.state, { ...force, leaseGeneration: 7 });
  const retried = step(expired.value.state, force);
  assert.equal(retried.state.tag, "resetting");
  refuses(retried.state, verified);
  assert.equal(
    step(retried.state, {
      ...verified,
      leaseGeneration: 8,
      enforcedMinGeneration: 9,
      resetAttemptId: force.resetAttemptId,
      now: 600,
    }).state.tag,
    "available",
  );
});
