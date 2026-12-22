import type { Id } from "../common/Id.ts";

/**
 * A probe that could not observe its target; the form of unavailable. It never counts as absent.
 */
export interface ProbeFailure {
  code: string;
  retryable: boolean;
  observationRef?: Id;
}
