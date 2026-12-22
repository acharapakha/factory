import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of gate.assess.v1: identifies the ship or deployment operation to assess. The gate loads all facts, evidence, labels, steers and policy itself rather than trusting caller-supplied references. A ship assessment names its item and traversal (rule gate-scope in src/rules-ship.ts).
 */
export interface GateAssessmentInput {
  gateKind: "ship" | "deploy";
  scope: Scope;
  operationKey: Id;
  previousApprovalId?: Id;
}
