import type { Id } from "../common/Id.ts";
import type { InputRef } from "../common/InputRef.ts";

/**
 * A run's response to a check-in trigger. Omitted answers are unknown. The server resolves evidence and summary references before storing the report. At most 32 references can be supplied, including the summary (rule check-in-reference-limit).
 */
export interface CheckInInput {
  schemaVersion: 1;
  triggerId: Id;
  onTrack?: boolean;
  blocked?: boolean;
  looping?: boolean;
  alternativesTried?: number;
  summaryRef?: InputRef;
  /**
   * @maxItems 32
   */
  evidenceRefs: InputRef[];
  requestHandle?: Id;
}
