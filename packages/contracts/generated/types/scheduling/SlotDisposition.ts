import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * A grant names the runner host for this slot. Once provisioned, every grant for the run must name the host holding its clone and home, even after slot release. If that host has no capacity, return unavailable. On binding_exhausted, hostId routes quota polls for the selected provider account without granting a slot or changing the provisioning host.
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
      hostId: Id;
      providerAccountRef: Id;
      resetsAt?: Instant;
    };
