/**
 * The state of one delivery, exactly the states of the delivery machine. acknowledged, redirected, bounced, refused and timed_out are final.
 */
export type DeliveryState =
  "posted" | "pending" | "presented" | "refused" | "acknowledged" | "redirected" | "held" | "bounced" | "timed_out";
