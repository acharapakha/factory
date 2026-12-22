import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of effect.reconcile.v1: settle an uncertain step from a probe's evidence, within the reconcile budget, or by the owner's cited decision.
 */
export type StepReconciliation =
  | {
      variant: "probe";
      operationId: Id;
      stepId: Id;
      scope: Scope;
      probeEvidenceRef: Id;
      reconcileAttempt: number;
    }
  | {
      variant: "owner";
      operationId: Id;
      stepId: Id;
      scope: Scope;
      decision: "adopt" | "retry" | "abandon";
      citationRef: Id;
    };
