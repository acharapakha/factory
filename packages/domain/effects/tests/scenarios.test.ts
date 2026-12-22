// The effect scenarios of packages/tooling/sim/scenarios, run on the code: tainted-ship-fix-reship,
// absence-after-observed, final-check-denial-reason and crash-around-dispatch-started. Only the
// effect_operation and effect_step instances are driven here; the authorization and approval
// instances belong to the policy domain and appear as the effects that ask them to move.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyStepEvent,
  type FinalCheckFields,
  finalCheckEvent,
  operationTransition,
} from "@acharapakha/factory-domain/effects";
import { drive, HOUR, instant, MINUTE, plan, receipt, shipped, T0 } from "./support.ts";

const ALL_HOLD = {
  generationValid: true,
  targetPreconditionsMatch: true,
  digestMatches: true,
  audienceMatches: true,
  conditionsSatisfied: true,
  revocationClear: true,
  approvalValid: true,
} as const;
const redCi: FinalCheckFields = { ...ALL_HOLD, result: "denied", conditionsSatisfied: false };
const revoked: FinalCheckFields = { ...ALL_HOLD, result: "denied", conditionsSatisfied: false, revocationClear: false };

const ship = (key: string) =>
  plan(key, [
    ["push", []],
    ["open_pr", ["push"]],
    ["merge", ["open_pr"]],
  ]);

// Why: a red CI on the head must reroute the ship (superseded_by_route, no owner step) with the applied
// steps listed, and the fixed head ships as a new operation that completes; otherwise a red CI either
// pages the owner or silently loses the pushed work.
test("tainted-ship-fix-reship: red CI supersedes the first ship by route; the re-ship completes", () => {
  const first = drive(ship("ship:head-1"), [
    ...shipped("push", T0),
    ...shipped("open_pr", instant(T0 + MINUTE)),
    ["merge", { type: finalCheckEvent(redCi) }],
  ]);
  assert.equal(first.plan.tag, "superseded_by_route");
  assert.equal(receipt(first.plan, "merge"), "denied");
  assert.ok(first.plan.tag === "superseded_by_route");
  assert.deepEqual(first.plan.partial, { applied: ["push", "open_pr"], notApplied: ["merge"], unresolved: [] });
  assert.equal(
    first.effects.some((e) => e.type === "notify_owner"),
    false,
  );

  const second = drive(
    plan("ship:head-2", [
      ["push", []],
      ["update_pr", ["push"]],
      ["merge", ["update_pr"]],
    ]),
    [
      ...shipped("push", instant(T0 + HOUR)),
      ...shipped("update_pr", instant(T0 + HOUR + MINUTE)),
      ...shipped("merge", instant(T0 + HOUR + 2 * MINUTE)),
    ],
  );
  assert.equal(second.plan.tag, "complete");
});

// Why: the two denial outcomes are exclusive and derived from the FinalCheck fields: only an unmet declared
// condition reroutes; any other denial of a partly applied operation goes to the owner, and a final
// operation refuses a later denial instead of being rerouted.
test("final-check-denial-reason: condition unmet reroutes, any other denial goes to the owner", () => {
  const partly = (key: string) => drive(ship(key), [...shipped("push", T0), ...shipped("open_pr", T0)]).plan;

  const one = drive(partly("ship:1"), [["merge", { type: finalCheckEvent(redCi) }]]).plan;
  assert.equal(one.tag, "superseded_by_route");
  const again = applyStepEvent(one, "merge", { type: "final_check_denied" });
  assert.deepEqual(again.ok ? "accepted" : again.error, {
    rejected: "invalid_transition",
    machine: "effect_step",
    state: "denied",
    event: "final_check_denied",
  });
  const rerouted = operationTransition(one, { type: "step_denied" });
  assert.equal(rerouted.ok ? "accepted" : rerouted.error.rejected, "invalid_transition");

  const two = drive(partly("ship:2"), [["merge", { type: finalCheckEvent(revoked) }]]);
  assert.equal(two.plan.tag, "needs_owner");
  assert.equal(receipt(two.plan, "merge"), "denied");
  assert.deepEqual(two.effects, [
    {
      type: "notify_owner",
      operationKey: "ship:2",
      partial: { applied: ["push", "open_pr"], notApplied: ["merge"], unresolved: [] },
    },
  ]);
});

// Why: an observed call whose result vanished may be dispatched again only after an authoritative absence,
// and because its invocation was consumed it needs a new authorization; reusing the old one would
// spend an approval twice.
test("absence-after-observed: the retry needs a new authorization, then verifies", () => {
  const run = drive(plan("op", [["publish", []]]), [
    ["publish", { type: "final_check_allowed" }],
    ["publish", { type: "dispatch_started", at: T0 }],
    ["publish", { type: "call_succeeded" }],
    ["publish", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
    ["publish", { type: "probe_absent_authoritative", at: instant(T0 + 2 * MINUTE) }],
  ]);
  assert.equal(receipt(run.plan, "publish"), "proposed");
  assert.deepEqual(run.effects.at(-1), { type: "request_authorization", stepKey: "publish", prior: "consumed" });
  assert.equal(
    run.effects.some((e) => e.type === "release_authority"),
    false,
  );

  const retried = drive(run.plan, shipped("publish", instant(T0 + 3 * MINUTE)));
  assert.equal(retried.plan.tag, "complete");
});

// Why: a crash before dispatch.started must leave no stuck step and spend no attempt, and a late
// dispatch.started from the dead attempt must be refused; a crash after it must go through reconciliation,
// never the shortcut, and release the reserved invocation only on an authoritative absence.
test("crash-around-dispatch-started: before the fact returns to proposed; after it reconciles", () => {
  const before = drive(plan("op-1", [["tag", []]]), [
    ["tag", { type: "final_check_allowed" }],
    ["tag", { type: "dispatch_ended_without_effect" }],
  ]);
  assert.equal(receipt(before.plan, "tag"), "proposed");
  assert.deepEqual(before.effects, [{ type: "release_authority", stepKey: "tag" }]);
  const late = applyStepEvent(before.plan, "tag", { type: "dispatch_started", at: T0 });
  assert.equal(late.ok ? "accepted" : late.error.rejected, "invalid_transition");
  const attempt2 = drive(before.plan, shipped("tag", T0));
  assert.equal(attempt2.plan.tag, "complete");
  assert.deepEqual(
    attempt2.effects.filter((e) => e.type === "call_connector"),
    [{ type: "call_connector", stepKey: "tag", attempt: 1 }],
  );

  const after = drive(plan("op-2", [["tag", []]]), [
    ["tag", { type: "final_check_allowed" }],
    ["tag", { type: "dispatch_started", at: T0 }],
  ]);
  const shortcut = applyStepEvent(after.plan, "tag", { type: "dispatch_ended_without_effect" });
  assert.equal(shortcut.ok ? "accepted" : shortcut.error.rejected, "invalid_transition");
  const reconciled = drive(after.plan, [
    ["tag", { type: "call_ambiguous" }],
    ["tag", { type: "reconcile_started" }],
    ["tag", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
  ]);
  assert.equal(receipt(reconciled.plan, "tag"), "proposed");
  assert.deepEqual(reconciled.effects, [
    { type: "run_probe", stepKey: "tag" },
    { type: "release_authority", stepKey: "tag" },
  ]);
  assert.equal(drive(reconciled.plan, shipped("tag", instant(T0 + 2 * MINUTE))).plan.tag, "complete");
});
