import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The result of scheduling.admit.v1: the slot and account reservations granted, with their generation and the runner host the slot is on, where every host activity under this grant runs; no slot now; or the binding's quota exhausted, so the run waits for quota.
 */
export type SlotDisposition =
  | {
      variant: "granted";
      /**
       * @minItems 1
       */
      reservationIds: Id[];
      generation: number;
      hostId: Id;
    }
  | {
      variant: "unavailable";
      reason: "no_slot" | "project_suspended";
    }
  | {
      variant: "binding_exhausted";
      providerAccountRef: Id;
      resetsAt?: Instant;
    };
