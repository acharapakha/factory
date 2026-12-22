import type { Id } from "../common/Id.ts";

/**
 * The result of releases.reserveBuildSlots.v1: every slot reserved, or a typed wait while the live builds of a family are at their limit.
 */
export type SlotReservation =
  | {
      variant: "reserved";
      reservationId: Id;
      /**
       * @minItems 1
       */
      families: string[];
    }
  | {
      variant: "waiting";
      reason: "slots_exhausted";
      /**
       * @minItems 1
       */
      blockingReleaseRefs: Id[];
    };
