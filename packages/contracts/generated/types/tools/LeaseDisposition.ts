import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";

/**
 * The answer to a lease request. A held lease carries the generation that fences every later renew and release.
 */
export type LeaseDisposition =
  | {
      variant: "queued";
      requestId: Id;
      position: number;
    }
  | {
      variant: "held";
      leaseId: Id;
      generation: number;
      expiresAt: Instant;
    }
  | {
      variant: "denied";
      reasonCode: string;
      itemId?: ItemId;
      denialEvidenceId?: Id;
    }
  | {
      variant: "quarantined";
      resourceRef: Id;
    };
