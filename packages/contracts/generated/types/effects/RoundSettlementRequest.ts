import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of effect.settleRound.v1: reconcile a step from the previous traversal at a round boundary. The result is a ProbeResult, or a ProbeFailure as its declared failure alternative.
 */
export interface RoundSettlementRequest {
  operationId: Id;
  stepId: Id;
  scope: Scope;
}
