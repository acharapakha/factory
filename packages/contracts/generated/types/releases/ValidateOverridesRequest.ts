import type { Id } from "../common/Id.ts";

/**
 * The input of releases.validateProjectOverrides.v1: validate a frozen candidate against the settings overrides of each project that follows the channel.
 */
export interface ValidateOverridesRequest {
  releaseId: Id;
  candidateRef: Id;
}
