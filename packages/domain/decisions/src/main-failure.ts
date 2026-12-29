import { type CheckResult, classifyCheckFailure } from "./check-failure.ts";

export function classifyMainFailure(merged: readonly CheckResult[], before: readonly CheckResult[]) {
  // Without the job on the commit before, nobody can tell whether the merge broke it.
  switch (before.length > 0 && classifyCheckFailure(merged, before)) {
    case "repeated_failure":
      return "caused_here";
    case "ci_base_failed":
      return "broken_before";
    case "single_failure":
      return "maybe_chance";
    default:
      return "unknown";
  }
}
