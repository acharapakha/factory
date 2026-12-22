// Probe results and final-check outcomes, turned into the step machine's events.

import type { EffectDeclaration, FinalCheck, ProbeFailure, ProbeResult } from "@acharapakha/factory-contracts";
import type { Instant } from "@acharapakha/factory-kernel";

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

/** The settle time in milliseconds, or null for `never`. A month has no fixed length, so `mo` is refused. */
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

/**
 * What a probe result means for the step. An absence is authoritative only when the probe says so, the
 * effect class declares a settle time other than `never`, and that time has passed since the last dispatch.
 * A probe that could not observe is never an absence.
 */
export function classifyProbe(
  result: ProbeResult | ProbeFailure,
  declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">,
  timing: ProbeTiming,
): ProbeOutcome {
  if (!("variant" in result)) return "probe_absent_nonauth_or_unavailable";
  switch (result.variant) {
    case "present_matching":
      return "probe_present_matching";
    case "present_conflicting":
      return "probe_present_conflicting";
    case "absent": {
      const settle = settleMs(declaration.absenceAuthoritativeAfter);
      const settled = settle !== null && timing.observedAt - timing.lastDispatchAt >= settle;
      return result.authoritative && settled ? "probe_absent_authoritative" : "probe_absent_nonauth_or_unavailable";
    }
  }
}

/** Whether a probe result allows another dispatch of the step: only an authoritative absence does. */
export function mayRedispatch(
  result: ProbeResult | ProbeFailure,
  declaration: Pick<EffectDeclaration, "absenceAuthoritativeAfter">,
  timing: ProbeTiming,
): boolean {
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
