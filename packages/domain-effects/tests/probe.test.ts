import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyProbe, finalCheckEvent, mayRedispatch } from "@acharapakha/factory-domain-effects";
import { instant, MINUTE, T0 } from "./support.ts";

const absent = (authoritative: boolean) =>
  ({ variant: "absent", authoritative, observedAt: "2026-12-22T10:00:00.000Z", evidenceRef: "obs-1" }) as const;
const fiveMinutes = { absenceAuthoritativeAfter: "5m" };
const settled = { lastDispatchAt: T0, observedAt: instant(T0 + 5 * MINUTE) };

// Why: only an authoritative absence allows another dispatch. A non-authoritative absence, a probe failure,
// a class that declares `never`, or a probe before the settle time has passed must not, or a slow or
// eventually consistent read would publish twice.
test("only an authoritative absence after the settle time allows a redispatch", () => {
  assert.equal(classifyProbe(absent(true), fiveMinutes, settled), "probe_absent_authoritative");
  assert.equal(mayRedispatch(absent(true), fiveMinutes, settled), true);

  const early = { lastDispatchAt: T0, observedAt: instant(T0 + 5 * MINUTE - 1) };
  const failure = { code: "timeout", retryable: true };
  for (const [result, declaration, timing] of [
    [absent(false), fiveMinutes, settled],
    [absent(true), { absenceAuthoritativeAfter: "never" }, settled],
    [absent(true), fiveMinutes, early],
    [failure, fiveMinutes, settled],
  ] as const) {
    assert.equal(classifyProbe(result, declaration, timing), "probe_absent_nonauth_or_unavailable");
    assert.equal(mayRedispatch(result, declaration, timing), false);
  }
});

// Why: a settle time in months has no fixed length; reading it as any number of milliseconds could
// allow a redispatch too early, so the declaration is refused by name.
test("a settle time in months is refused", () => {
  assert.throws(() => classifyProbe(absent(true), { absenceAuthoritativeAfter: "1mo" }, settled), /"1mo"/);
});

const ALL_HOLD = {
  generationValid: true,
  targetPreconditionsMatch: true,
  digestMatches: true,
  audienceMatches: true,
  conditionsSatisfied: true,
  revocationClear: true,
  approvalValid: true,
} as const;

// Why: condition_unmet keeps the approval and reroutes, so it must be derived only when conditionsSatisfied is
// the one false field; a denial with every field true (a replay at the invocation limit) is a plain denial.
test("finalCheckEvent derives exactly one event from the fields", () => {
  assert.equal(finalCheckEvent({ ...ALL_HOLD, result: "allowed" }), "final_check_allowed");
  assert.equal(finalCheckEvent({ ...ALL_HOLD, result: "reassessment_required" }), "final_check_reassessment_required");
  assert.equal(
    finalCheckEvent({ ...ALL_HOLD, result: "denied", conditionsSatisfied: false }),
    "final_check_condition_unmet",
  );
  assert.equal(
    finalCheckEvent({ ...ALL_HOLD, result: "denied", conditionsSatisfied: false, digestMatches: false }),
    "final_check_denied",
  );
  assert.equal(finalCheckEvent({ ...ALL_HOLD, result: "denied" }), "final_check_denied");
});
