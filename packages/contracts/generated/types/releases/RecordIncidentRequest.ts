import type { Id } from "../common/Id.ts";

/**
 * The input of releases.recordIncident.v1: record one incident linked to its ship decision, failure signature, affected work and halt, with the rollback, recovery check and bug item once they exist.
 */
export interface RecordIncidentRequest {
  releaseId: Id;
  candidateRef: Id;
  shipDecisionRef: Id;
  failureSignature: Id;
  /**
   * @minItems 1
   */
  affectedWorkRefs: Id[];
  haltRecordRef: Id;
  rollbackRef?: Id;
  recoveryVerificationRef?: Id;
  bugItemRef?: Id;
}
