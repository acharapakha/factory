// Probe results and final-check outcomes, turned into the step machine's events.

import type { EffectDeclaration, FinalCheck, ProbeFailure, ProbeResult } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { DEFAULT_BUDGET, later } from "./budget.ts";
import type { StepKey } from "./effects.ts";
import type { OperationPlan } from "./operation.ts";

/** The step event a probe result becomes. */
export type ProbeOutcome =
  | "probe_present_matching"
  | "probe_present_conflicting"
  | "probe_absent_authoritative"
  | "probe_absent_nonauth_or_unavailable";

export interface ProbeTiming {
  /** When the step's last `dispatch_started` fact was committed. */
  readonly lastDispatchAt: Instant;
  /** When the probe observed. */
  readonly observedAt: Instant;
}

const UNIT_MS = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/**
 * The settle time in milliseconds, or null for `never`. The contract admits only fixed-length units; anything
 * else reaching here (a month, say) is refused by name rather than read as some number of milliseconds.
 */
function settleMs(after: string): number | null {
  if (after === "never") return null;
  const match = /^([0-9]+)(ms|s|m|h|d)$/.exec(after);
  const [, amount, unit] = match ?? [];
  if (amount === undefined || (unit !== "ms" && unit !== "s" && unit !== "m" && unit !== "h" && unit !== "d"))
    throw new RangeError(
      `absenceAuthoritativeAfter ${JSON.stringify(after)} is not never or a whole number of ms, s, m, h or d`,
    );
  return Number(amount) * UNIT_MS[unit];
}

/** When an absence of the effect dispatched at `lastDispatchAt` starts to count as proof, or null for never. */
export function absenceSettlesAt(
  declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">,
  lastDispatchAt: Instant,
): Instant | null {
  const settle = settleMs(declaration.absenceAuthoritativeAfter);
  return settle === null ? null : later(lastDispatchAt, settle);
}

/**
 * What a probe result means for the step when whoever answered has already judged the absence. A probe that
 * could not observe is never an absence.
 */
export function judgedProbe(result: ProbeResult | ProbeFailure): ProbeOutcome {
  if (!("variant" in result)) return "probe_absent_nonauth_or_unavailable";
  switch (result.variant) {
    case "present_matching":
      return "probe_present_matching";
    case "present_conflicting":
      return "probe_present_conflicting";
    case "absent":
      return result.authoritative ? "probe_absent_authoritative" : "probe_absent_nonauth_or_unavailable";
  }
}

/**
 * Judges what the connector's probe found. An absence is authoritative only when the probe says so, the
 * effect class declares a settle time other than `never`, and that time has passed since the last dispatch.
 */
export function classifyProbe(
  result: ProbeResult | ProbeFailure,
  declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">,
  timing: ProbeTiming,
): ProbeOutcome {
  const outcome = judgedProbe(result);
  if (outcome !== "probe_absent_authoritative") return outcome;
  const settlesAt = absenceSettlesAt(declaration, timing.lastDispatchAt);
  return settlesAt !== null && timing.observedAt >= settlesAt ? outcome : "probe_absent_nonauth_or_unavailable";
}

/**
 * Whether a probe result allows another dispatch of a step: only an authoritative absence, and only while
 * the operation is planned or in progress (never once cancelled, refused or waiting for the owner), the step
 * is reconciling, fewer than the budgeted attempts were made, and the reconcile window since the last
 * dispatch is still open. Whatever the probe says, anything else is false.
 */
export function mayRedispatch(
  plan: OperationPlan,
  stepKey: StepKey,
  result: ProbeResult | ProbeFailure,
  declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">,
  observedAt: Instant,
): boolean {
  if (plan.tag !== "planned" && plan.tag !== "in_progress") return false;
  const receipt = plan.steps.find((s) => s.stepKey === stepKey)?.receipt;
  if (receipt?.tag !== "reconciling") return false;
  if (receipt.attempts >= DEFAULT_BUDGET.dispatchAttempts) return false;
  if (observedAt - receipt.lastDispatchAt >= DEFAULT_BUDGET.reconcileWindowMs) return false;
  const timing = { lastDispatchAt: receipt.lastDispatchAt, observedAt };
  return classifyProbe(result, declaration, timing) === "probe_absent_authoritative";
}

export type FinalCheckFields = Pick<
  FinalCheck,
  | "result"
  | "generationValid"
  | "targetPreconditionsMatch"
  | "digestMatches"
  | "audienceMatches"
  | "conditionsSatisfied"
  | "revocationClear"
  | "approvalValid"
>;

export type FinalCheckEvent =
  "final_check_allowed" | "final_check_reassessment_required" | "final_check_condition_unmet" | "final_check_denied";

/**
 * The one step event a final check becomes. A denial whose only false field is `conditionsSatisfied` is
 * `final_check_condition_unmet` (the approval stands); any other denial, including one with every field
 * true, is `final_check_denied`.
 */
export function finalCheckEvent(check: FinalCheckFields): FinalCheckEvent {
  if (check.result === "allowed") return "final_check_allowed";
  if (check.result === "reassessment_required") return "final_check_reassessment_required";
  const othersHold =
    check.generationValid &&
    check.targetPreconditionsMatch &&
    check.digestMatches &&
    check.audienceMatches &&
    check.revocationClear &&
    check.approvalValid;
  return othersHold && !check.conditionsSatisfied ? "final_check_condition_unmet" : "final_check_denied";
}
