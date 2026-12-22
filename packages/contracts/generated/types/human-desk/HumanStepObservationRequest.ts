import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of humanDesk.observeStep.v1: check the external system for a human step under a monotonically increasing observation sequence number.
 */
export interface HumanStepObservationRequest {
  stepId: Id;
  scope: Scope;
  observationSeq: number;
}
