import type { Id } from "../common/Id.ts";

/**
 * The input of releases.readExposureReport.v1: read what a canary experiment has exposed so far.
 */
export interface ReadExposureReportRequest {
  releaseId: Id;
  candidateRef: Id;
  experimentId: Id;
  manifestRef: Id;
}
