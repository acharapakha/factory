import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * A grant names the runner host for this slot. Once provisioned, every grant for the run must name the host holding its clone and home, even after slot release. If that host has no capacity, return unavailable. On binding_exhausted, hostId routes quota polls for the selected provider account without granting a slot or changing the provisioning host. When every slot is taken, heldBy names the runs that hold them.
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
      /**
       * @minItems 1
       */
      heldBy?: RunId[];
    }
  | {
      variant: "binding_exhausted";
      hostId: Id;
      providerAccountRef: Id;
      resetsAt?: Instant;
      reason?: "rate_limited" | "provider_down" | "quota_exhausted";
    };
