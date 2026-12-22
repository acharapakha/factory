import type { Id } from "../common/Id.ts";

/**
 * What an operation that stopped short applied: the exact applied, not-applied and unresolved steps, why it stopped, and the evidence for each list.
 */
export interface PartialDisposition {
  appliedStepIds: Id[];
  notAppliedStepIds: Id[];
  unresolvedStepIds: Id[];
  cause: Id;
  evidenceRefs: Id[];
}
