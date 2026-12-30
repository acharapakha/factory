import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemState } from "../pipeline/ItemState.ts";
import type { RecordAcceptedInput } from "../ship/RecordAcceptedInput.ts";

/**
 * Stored item position, owner decision, last finished change and delivery facts before a new round. finishedRevision names the writer commit before any join and is absent when only the pinned head is known.
 */
export interface RoundState {
  status: ItemState;
  revision: number;
  denied: boolean;
  /**
   * Whether the stored route has reached implementation.
   */
  implemented?: boolean;
  headRevision?: Id;
  finishedRevision?: Id;
  mergedOperationId?: Id;
  mergedAcceptance?: RecordAcceptedInput;
  completedPublication?: {
    operationKey: Id;
    traversalId: Id;
  };
  shipment?: {
    operationId: Id;
    traversalId: Id;
    stepId: Id;
    /**
     * The next write under the original shipment approval.
     */
    publication?: {
      operationKey: Id;
      approval: {
        approvalId: Id;
        stepScopeDigest: Digest;
      };
    };
  };
}
