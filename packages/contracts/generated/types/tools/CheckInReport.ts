import type { Id } from "../common/Id.ts";
import type { Ref } from "../common/Ref.ts";

/**
 * A run's own report for a check-in trigger. It is an assertion, never a substitute for objective evidence, and an absent report is itself a typed assessment input. Every reference carries its labels.
 */
export interface CheckInReport {
  schemaVersion: number;
  triggerId: Id;
  onTrack?: boolean;
  blocked?: boolean;
  looping?: boolean;
  alternativesTried?: number;
  summaryRef?: Ref;
  evidenceRefs: Ref[];
}
