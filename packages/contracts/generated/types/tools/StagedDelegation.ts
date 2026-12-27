import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * A request staged for this turn. Only a final result publishes it for a decision.
 */
export interface StagedDelegation {
  requestIdentity: RequestIdentity;
  disposition: "staged";
  next: string;
}
