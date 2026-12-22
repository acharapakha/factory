import type { Id } from "../common/Id.ts";

/**
 * Availability at a channel binding, independent of the command disposition.
 */
export interface DeliveryView {
  bindingId?: Id;
  state: "pending" | "available" | "blocked" | "uncertain";
  reasonCode?: Id;
}
