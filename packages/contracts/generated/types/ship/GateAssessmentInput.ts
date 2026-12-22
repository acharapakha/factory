import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of gate.assess.v1: which ship or deployment gate to assess, for what scope, against the steer list, the contract amendments and the scope report. The labels of the inputs decide whether a verdict can be more than advisory.
 */
export interface GateAssessmentInput {
  gateId: Id;
  gateKind: "ship" | "deploy";
  scope: Scope;
  steerListRef: Id;
  contractAmendmentRefs: Id[];
  scopeReportRef: Id;
  labels: Labels;
}
