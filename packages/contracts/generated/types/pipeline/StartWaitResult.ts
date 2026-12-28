/**
 * Whether the delivery could give up its place.
 */
export type StartWaitResult =
  | {
      variant: "waiting";
    }
  | {
      variant: "refused";
      reason: "cannot_wait";
    };
