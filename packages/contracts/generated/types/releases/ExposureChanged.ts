import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The signal releases.exposureChanged.v1: a canary experiment has a new exposure report.
 */
export interface ExposureChanged {
  experimentId: Id;
  exposureReportRef: Id;
  observedAt: Instant;
}
