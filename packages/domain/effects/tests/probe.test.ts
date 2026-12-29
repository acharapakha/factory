import { describe, expect, it } from "bun:test";
import {
  classifyProbe,
  finalCheckEvent,
  mayRedispatch,
  type OperationPlan,
  operationTransition,
} from "@acharapakha/factory-domain/effects";
import { drive, HOUR, instant, MINUTE, plan, T0 } from "./support.ts";

const absent = (authoritative: boolean) =>
  ({ variant: "absent", authoritative, observedAt: "2026-12-22T10:00:00.000Z", evidenceRef: "obs-1" }) as const;
const fiveMinutes = { absenceAuthoritativeAfter: "5m" };
const settled = { lastDispatchAt: T0, observedAt: instant(T0 + 5 * MINUTE) };

/** A one-step plan whose step is reconciling after `attempts` dispatches, the last at T0. */
function reconcilingAfter(attempts: number): OperationPlan {
  const failed = [
    ["a", { type: "final_check_allowed" }],
    ["a", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_failed_definitely" }],
  ] as const;
  return drive(plan("op", [["a", []]]), [
    ...Array.from({ length: attempts - 1 }, () => failed).flat(),
    ["a", { type: "final_check_allowed" }],
    ["a", { type: "dispatch_started", at: T0 }],
    ["a", { type: "call_ambiguous" }],
    ["a", { type: "reconcile_started" }],
  ]).plan;
}

const ALL_HOLD = {
  generationValid: true,
  targetPreconditionsMatch: true,
  digestMatches: true,
  audienceMatches: true,
  conditionsSatisfied: true,
  revocationClear: true,
  approvalValid: true,
} as const;

describe("probe", () => {
  // Why: only an authoritative absence after the settle time counts as one. A non-authoritative absence, a
  // probe failure, a class that declares `never`, or a probe before the settle time has passed must not, or a
  // slow or eventually consistent read would publish twice.
  it("only an authoritative absence after the settle time is classified authoritative", () => {
    expect(classifyProbe(absent(true), fiveMinutes, settled)).toBe("probe_absent_authoritative");
    const early = { lastDispatchAt: T0, observedAt: instant(T0 + 5 * MINUTE - 1) };
    const failure = { code: "timeout", retryable: true };
    for (const [result, declaration, timing] of [
      [absent(false), fiveMinutes, settled],
      [absent(true), { absenceAuthoritativeAfter: "never" }, settled],
      [absent(true), fiveMinutes, early],
      [failure, fiveMinutes, settled],
    ] as const) {
      expect(classifyProbe(result, declaration, timing)).toBe("probe_absent_nonauth_or_unavailable");
    }
  });

  // Why: an authoritative absence allows another dispatch only within both budgets and while the operation may
  // still dispatch. Out of attempts, past the reconcile window, after a cancel, or for a step that is not
  // reconciling, the answer is no whatever the probe says, or a fourth connector call could go out.
  it("mayRedispatch holds the budgets, the cancel and the receipt, whatever the probe says", () => {
    const yes = absent(true);
    const settledAt = instant(T0 + 5 * MINUTE);
    expect(mayRedispatch(reconcilingAfter(2), "a", yes, fiveMinutes, settledAt)).toBe(true);
    expect(mayRedispatch(reconcilingAfter(3), "a", yes, fiveMinutes, settledAt)).toBe(false);
    expect(mayRedispatch(reconcilingAfter(1), "a", yes, fiveMinutes, instant(T0 + 2 * HOUR - 1))).toBe(true);
    expect(mayRedispatch(reconcilingAfter(1), "a", yes, fiveMinutes, instant(T0 + 2 * HOUR))).toBe(false);
    expect(mayRedispatch(reconcilingAfter(1), "a", absent(false), fiveMinutes, settledAt)).toBe(false);

    const cancelled = operationTransition(reconcilingAfter(1), { type: "item_cancelled" });
    if (!cancelled.ok) expect.unreachable();
    expect(mayRedispatch(cancelled.value.state, "a", yes, fiveMinutes, settledAt)).toBe(false);

    const observed = drive(plan("op", [["a", []]]), [
      ["a", { type: "final_check_allowed" }],
      ["a", { type: "dispatch_started", at: T0 }],
      ["a", { type: "call_succeeded" }],
    ]).plan;
    expect(mayRedispatch(observed, "a", yes, fiveMinutes, settledAt)).toBe(false);
  });

  // Why: a settle time in months has no fixed length; reading it as any number of milliseconds could
  // allow a redispatch too early, so the declaration is refused by name.
  it("a settle time in months is refused", () => {
    expect(() => classifyProbe(absent(true), { absenceAuthoritativeAfter: "1mo" }, settled)).toThrow(/"1mo"/);
  });

  // Why: condition_unmet keeps the approval and reroutes, so it must be derived only when conditionsSatisfied is
  // the one false field; a denial with every field true (a replay at the invocation limit) is a plain denial.
  it("finalCheckEvent derives exactly one event from the fields", () => {
    expect(finalCheckEvent({ ...ALL_HOLD, result: "allowed" })).toBe("final_check_allowed");
    expect(finalCheckEvent({ ...ALL_HOLD, result: "reassessment_required" })).toBe("final_check_reassessment_required");
    expect(finalCheckEvent({ ...ALL_HOLD, result: "denied", conditionsSatisfied: false })).toBe(
      "final_check_condition_unmet",
    );
    expect(finalCheckEvent({ ...ALL_HOLD, result: "denied", conditionsSatisfied: false, digestMatches: false })).toBe(
      "final_check_denied",
    );
    expect(finalCheckEvent({ ...ALL_HOLD, result: "denied" })).toBe("final_check_denied");
  });
});
