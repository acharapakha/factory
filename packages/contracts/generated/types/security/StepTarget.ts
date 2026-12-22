import type { Id } from "../common/Id.ts";

/**
 * What one approved step acts on, in the target system's own terms.
 */
export interface StepTarget {
  system: Id;
  object: string;
  revision?: string;
}
