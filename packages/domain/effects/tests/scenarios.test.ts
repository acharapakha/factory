// The effect scenarios of packages/tooling/sim/scenarios, run on the code: tainted-ship-fix-reship,
// absence-after-observed, final-check-denial-reason and crash-around-dispatch-started. Only the
// effect_operation and effect_step instances are driven here; the authorization and approval
// instances belong to the policy domain and appear as the effects that ask them to move.

import { describe, expect, it } from "bun:test";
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

describe("scenarios", () => {
  // Why: a red CI on the head must reroute the ship (superseded_by_route, no owner step) with the applied
  // steps listed, and the fixed head ships as a new operation that completes; otherwise a red CI either
  // pages the owner or silently loses the pushed work.
  it("tainted-ship-fix-reship: red CI supersedes the first ship by route; the re-ship completes", () => {
    const first = drive(ship("ship:head-1"), [
      ...shipped("push", T0),
      ...shipped("open_pr", instant(T0 + MINUTE)),
      ["merge", { type: finalCheckEvent(redCi) }],
    ]);
    if (first.plan.tag !== "superseded_by_route") expect.unreachable();
    expect(receipt(first.plan, "merge")).toBe("denied");
    if (!(first.plan.tag === "superseded_by_route")) expect.unreachable();
    expect(first.plan.partial).toStrictEqual({ applied: ["push", "open_pr"], notApplied: ["merge"], unresolved: [] });
    expect(first.effects.some((e) => e.type === "notify_owner")).toBe(false);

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
    if (second.plan.tag !== "complete") expect.unreachable();
  });

  // Why: the two denial outcomes are exclusive and derived from the FinalCheck fields: only an unmet declared
  // condition reroutes; any other denial of a partly applied operation goes to the owner, and a final
  // operation refuses a later denial instead of being rerouted.
  it("final-check-denial-reason: condition unmet reroutes, any other denial goes to the owner", () => {
    const partly = (key: string) => drive(ship(key), [...shipped("push", T0), ...shipped("open_pr", T0)]).plan;

    const one = drive(partly("ship:1"), [["merge", { type: finalCheckEvent(redCi) }]]).plan;
    if (one.tag !== "superseded_by_route") expect.unreachable();
    const again = applyStepEvent(one, "merge", { type: "final_check_denied" });
    expect(again.ok ? "accepted" : again.error).toStrictEqual({
      rejected: "invalid_transition",
      machine: "effect_step",
      state: "denied",
      event: "final_check_denied",
    });
    const rerouted = operationTransition(one, { type: "step_denied" });
    if ((rerouted.ok ? "accepted" : rerouted.error.rejected) !== "invalid_transition") expect.unreachable();

    const two = drive(partly("ship:2"), [["merge", { type: finalCheckEvent(revoked) }]]);
    if (two.plan.tag !== "needs_owner") expect.unreachable();
    expect(receipt(two.plan, "merge")).toBe("denied");
    expect(two.effects).toStrictEqual([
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
  it("absence-after-observed: the retry needs a new authorization, then verifies", () => {
    const run = drive(plan("op", [["publish", []]]), [
      ["publish", { type: "final_check_allowed" }],
      ["publish", { type: "dispatch_started", at: T0 }],
      ["publish", { type: "call_succeeded" }],
      ["publish", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
      ["publish", { type: "probe_absent_authoritative", at: instant(T0 + 2 * MINUTE) }],
    ]);
    expect(receipt(run.plan, "publish")).toBe("proposed");
    expect(run.effects.at(-1)).toStrictEqual({ type: "request_authorization", stepKey: "publish", prior: "consumed" });
    expect(run.effects.some((e) => e.type === "release_authority")).toBe(false);

    const retried = drive(run.plan, shipped("publish", instant(T0 + 3 * MINUTE)));
    if (retried.plan.tag !== "complete") expect.unreachable();
  });

  // Why: a crash before dispatch.started must leave no stuck step and spend no attempt, and a late
  // dispatch.started from the dead attempt must be refused; a crash after it must go through reconciliation,
  // never the shortcut, and release the reserved invocation only on an authoritative absence.
  it("crash-around-dispatch-started: before the fact returns to proposed; after it reconciles", () => {
    const before = drive(plan("op-1", [["tag", []]]), [
      ["tag", { type: "final_check_allowed" }],
      ["tag", { type: "dispatch_ended_without_effect" }],
    ]);
    expect(receipt(before.plan, "tag")).toBe("proposed");
    expect(before.effects).toStrictEqual([{ type: "release_authority", stepKey: "tag" }]);
    const late = applyStepEvent(before.plan, "tag", { type: "dispatch_started", at: T0 });
    if ((late.ok ? "accepted" : late.error.rejected) !== "invalid_transition") expect.unreachable();
    const attempt2 = drive(before.plan, shipped("tag", T0));
    if (attempt2.plan.tag !== "complete") expect.unreachable();
    expect(attempt2.effects.filter((e) => e.type === "call_connector")).toStrictEqual([
      { type: "call_connector", stepKey: "tag", attempt: 1 },
    ]);

    const after = drive(plan("op-2", [["tag", []]]), [
      ["tag", { type: "final_check_allowed" }],
      ["tag", { type: "dispatch_started", at: T0 }],
    ]);
    const shortcut = applyStepEvent(after.plan, "tag", { type: "dispatch_ended_without_effect" });
    if ((shortcut.ok ? "accepted" : shortcut.error.rejected) !== "invalid_transition") expect.unreachable();
    const reconciled = drive(after.plan, [
      ["tag", { type: "call_ambiguous" }],
      ["tag", { type: "reconcile_started" }],
      ["tag", { type: "probe_absent_authoritative", at: instant(T0 + MINUTE) }],
    ]);
    expect(receipt(reconciled.plan, "tag")).toBe("proposed");
    expect(reconciled.effects).toStrictEqual([
      { type: "run_probe", stepKey: "tag" },
      { type: "release_authority", stepKey: "tag" },
    ]);
    if (drive(reconciled.plan, shipped("tag", instant(T0 + 2 * MINUTE))).plan.tag !== "complete") expect.unreachable();
  });
});
