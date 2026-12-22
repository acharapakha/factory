import type { Id } from "../common/Id.ts";

/**
 * The input of releases.reserveBuildSlots.v1: reserve a live-build slot in each changed family, in one transaction.
 */
export interface ReserveBuildSlotsRequest {
  releaseId: Id;
  candidateRef: Id;
  /**
   * @minItems 1
   */
  families: string[];
}
