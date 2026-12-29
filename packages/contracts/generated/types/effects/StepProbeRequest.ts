import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of effect.probe.v1: probe a step's target during dispatch or at a round boundary. The result is a ProbeResult, or a ProbeFailure as its declared failure alternative.
 */
export interface StepProbeRequest {
  operationId: Id;
  stepId: Id;
  scope: Scope;
  from: "observed" | "reconciling" | "round";
}
