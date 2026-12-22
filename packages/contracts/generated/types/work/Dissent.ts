import type { Id } from "../common/Id.ts";

/**
 * One quorum member's recorded disagreement, kept in the final artifact with how it was treated. The disposition is closed.
 */
export interface Dissent {
  memberRef: Id;
  candidateRef?: Id;
  scenarioRefs: Id[];
  positionRef: Id;
  strongestArgumentRef: Id;
  disposition: "retained" | "incorporated" | "overruled" | "unresolved";
  responseRef?: Id;
}
