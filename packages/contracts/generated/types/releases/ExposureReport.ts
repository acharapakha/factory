import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The result of releases.readExposureReport.v1: the items and operations a canary exposed in a window, against its baseline, and whether that is enough evidence, too little, or a regression.
 */
export interface ExposureReport {
  experimentId: Id;
  manifestRef: Id;
  eligibleItemCount: number;
  exposedItemRefs: Id[];
  operations: {
    capability: string;
    observedCount: number;
    successCount: number;
    failureRefs: Id[];
  }[];
  baselineRef: Id;
  observedFrom: Instant;
  observedTo: Instant;
  outcome: "sufficient" | "insufficient" | "regressed";
}
