import { describe, expect, it } from "bun:test";
import {
  DEFAULT_BUDGET,
  reconcileBackoffMs,
  type StepState,
  stepTransition,
} from "@acharapakha/factory-domain/effects";
import { HOUR, instant, MINUTE, step, T0 } from "./support.ts";

const fresh: StepState = { tag: "proposed", stepKey: "push", attempts: 0, applied: "not_applied" };
const failOnce = [
  { type: "final_check_allowed" },
  { type: "dispatch_started", at: T0 },
  { type: "call_failed_definitely" },
] as const;

const reconciling = step(fresh, [
  { type: "final_check_allowed" },
  { type: "dispatch_started", at: T0 },
  { type: "call_ambiguous" },
  { type: "reconcile_started" },
]).state;

const reconcilingAt = (attempts: number): StepState => ({
  tag: "reconciling",
  stepKey: "push",
  attempts,
  applied: "unknown",
  lastDispatchAt: T0,
  invocation: "reserved",
  missedProbes: 0,
});

describe("step", () => {
  // Why: v1's retry budget is three dispatch attempts. A definite failure inside it must return the step to
  // a fresh final check; the third must go to the owner, or a rejected call is retried forever.
  it("a definite failure retries within three attempts and goes to the owner on the third", () => {
    const second = step(fresh, [...failOnce, ...failOnce]);
    expect(second.state).toStrictEqual({
      tag: "proposed",
      stepKey: "push",
      attempts: 2,
      lastDispatchAt: T0,
      applied: "not_applied",
    });
    // Each rejected call gives its reserved invocation back, or the retry's final check would find none left.
    expect(second.effects.at(-1)).toStrictEqual({ type: "release_authority", stepKey: "push" });
    if (DEFAULT_BUDGET.dispatchAttempts !== 3) expect.unreachable();
    const third = step(second.state, failOnce);
    expect(third.state).toStrictEqual({
      tag: "needs_owner",
      stepKey: "push",
      attempts: 3,
      lastDispatchAt: T0,
      cause: "retry_budget_spent",
      invocation: "released",
      applied: "not_applied",
    });
  });

  // Why: the budget limits calls to the host. A call that never left must not use it up, however often that happens.
  it("a call that never left spends no attempt", () => {
    const unsent = [...failOnce.slice(0, 2), { type: "call_never_left" }] as const;
    const { state, effects } = step(fresh, [...failOnce, ...unsent, ...unsent, ...unsent]);
    expect(state).toStrictEqual({
      tag: "proposed",
      stepKey: "push",
      attempts: 1,
      lastDispatchAt: T0,
      applied: "not_applied",
    });
    expect(effects.at(-1)).toStrictEqual({ type: "release_authority", stepKey: "push" });
  });

  // Why: a non-authoritative absence or an unavailable probe never leads to another dispatch: the step keeps
  // reconciling with a backoff of 30 s doubling to 10 min, so an eventually consistent read cannot publish twice.
  it("a non-authoritative absence keeps reconciling with a capped backoff, never redispatching", () => {
    const probes = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      type: "probe_absent_nonauth_or_unavailable" as const,
      at: instant(T0 + n * MINUTE),
    }));
    const run = step(reconciling, probes);
    if (run.state.tag !== "reconciling") expect.unreachable();
    const waits = run.effects.map((e, n) => (e.type === "schedule_probe" ? e.at - (T0 + (n + 1) * MINUTE) : e.type));
    expect(waits).toStrictEqual([30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]);
    expect(reconcileBackoffMs(20)).toBe(600_000);
  });

  // Why: reconciliation is bounded at 2 h after the last dispatch: just inside it keeps probing, at the limit
  // the step goes to the owner with its cause, so an unresolved step is never left reconciling forever.
  it("reconciliation stops at two hours after the last dispatch", () => {
    const inside = step(reconciling, [{ type: "probe_absent_nonauth_or_unavailable", at: instant(T0 + 2 * HOUR - 1) }]);
    if (inside.state.tag !== "reconciling") expect.unreachable();
    const atLimit = step(reconciling, [{ type: "probe_absent_nonauth_or_unavailable", at: instant(T0 + 2 * HOUR) }]);
    expect(atLimit.state).toStrictEqual({
      tag: "needs_owner",
      stepKey: "push",
      attempts: 1,
      cause: "reconcile_budget_spent",
      lastDispatchAt: T0,
      invocation: "reserved",
      applied: "unknown",
    });
  });

  // Why: a target that exists but differs (a tag pointing at another commit) is never overwritten; the owner
  // decides, and adopting it records completion with the owner's decision as its evidence.
  it("a conflicting target goes to the owner, who may adopt it", () => {
    const run = step(reconciling, [
      { type: "probe_present_conflicting" },
      { type: "owner_adopt", decisionRef: "decision-1" },
    ]);
    expect(run.state).toStrictEqual({
      tag: "verified",
      how: "owner_adopted",
      decisionRef: "decision-1",
      lastDispatchAt: T0,
      stepKey: "push",
      attempts: 1,
      applied: "unknown",
    });
    expect(run.effects.at(-1)).toStrictEqual({ type: "record_completion", stepKey: "push", how: "owner_adopted" });
  });

  // Why: the push of a dead sender can land after its absence released the step. Whatever the owner says about it, the step
  // must no longer count as never applied, and only an answer "by hand" may say that nobody waits for it.
  it("an effect found after its release goes to the owner and stays possibly applied", () => {
    const released = step(reconciling, [{ type: "probe_absent_authoritative", at: instant(T0 + 6 * MINUTE) }]).state;
    const denied = step(released, [{ type: "final_check_denied" }]).state;
    expect([released.tag, denied.tag]).toStrictEqual(["proposed", "denied"]);
    for (const from of [released, denied]) {
      const found = step(from, [{ type: "found_after_release" }]);
      expect(found.state).toMatchObject({
        tag: "needs_owner",
        cause: "found_after_release",
        applied: "unknown",
      });
      const adopted = step(found.state, [{ type: "owner_adopt", decisionRef: "d" }]).state;
      expect(adopted).toMatchObject({ tag: "verified", how: "owner_adopted", applied: "unknown" });
      const byHand = step(found.state, [{ type: "owner_abandon", decisionRef: "d", handled: "by_hand" }]).state;
      expect(byHand).toMatchObject({ tag: "abandoned", handled: "by_hand", applied: "unknown" });
    }
    // Also where an absence had been proved, or where the use was still reserved.
    const conflict = step(reconciling, [{ type: "probe_present_conflicting" }]).state;
    const absent = step(reconciling, [{ type: "probe_absent_authoritative", at: instant(T0 + 3 * HOUR) }]).state;
    for (const [from, invocation] of [
      [conflict, "consumed"],
      [absent, "released"],
    ] as const) {
      const { state } = step(from, [{ type: "owner_abandon", decisionRef: "d", handled: "by_hand" }]);
      expect(state).toMatchObject({ applied: "unknown", invocation });
    }
  });

  // Why: an event the state does not accept is a typed rejection that keeps the state and event, never a silent
  // no-op (the rejection path is shared by every transition, so one case covers it).
  it("an unaccepted event is rejected as invalid_transition with the state and event", () => {
    const event = { type: "call_succeeded" } as const;
    expect(stepTransition(fresh, event)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: fresh, event },
    });
  });

  // Why: an authoritative absence returns the step to dispatch only within both budgets. With three attempts
  // made, or at the end of the reconcile window, it goes to the owner as provably not applied, releasing the
  // unused reservation, so no fourth connector call can follow.
  it("an authoritative absence past either budget goes to the owner, never to another dispatch", () => {
    const absentAt = (ms: number) => ({ type: "probe_absent_authoritative", at: instant(T0 + ms) }) as const;
    if (step(reconcilingAt(2), [absentAt(MINUTE)]).state.tag !== "proposed") expect.unreachable();
    if (step(reconcilingAt(1), [absentAt(2 * HOUR - 1)]).state.tag !== "proposed") expect.unreachable();
    for (const run of [step(reconcilingAt(3), [absentAt(MINUTE)]), step(reconcilingAt(1), [absentAt(2 * HOUR)])]) {
      if (!(run.state.tag === "needs_owner")) expect.unreachable();
      if (run.state.cause !== "absent_past_budget") expect.unreachable();
      if (run.state.lastDispatchAt !== T0) expect.unreachable();
      expect(run.effects).toStrictEqual([{ type: "release_authority", stepKey: "push" }]);
    }
  });

  // Why: an owner retry fails closed: it never reuses the old authority and never releases a reservation whose
  // attempt may still have taken effect; it asks for a new authorization and says what the last attempt holds.
  it("an owner retry asks for a new authorization, keeping what the last invocation holds", () => {
    const unresolved = step(reconcilingAt(1), [
      { type: "probe_absent_nonauth_or_unavailable", at: instant(T0 + 2 * HOUR) },
      { type: "owner_retry", decisionRef: "d-1" },
    ]);
    if (unresolved.state.tag !== "proposed") expect.unreachable();
    expect(unresolved.effects).toStrictEqual([{ type: "request_authorization", stepKey: "push", prior: "reserved" }]);

    const consumed = step(fresh, [
      { type: "final_check_allowed" },
      { type: "dispatch_started", at: T0 },
      { type: "call_succeeded" },
      { type: "probe_present_conflicting" },
      { type: "owner_retry", decisionRef: "d-2" },
    ]);
    expect(consumed.effects.at(-1)).toStrictEqual({
      type: "request_authorization",
      stepKey: "push",
      prior: "consumed",
    });
  });
});
