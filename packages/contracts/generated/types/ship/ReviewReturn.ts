import type { Id } from "../common/Id.ts";

/**
 * Only a recorded return gives the reference and the number among all returns of the item. The finding stays in the project's artifact store.
 */
export type ReviewReturn =
  | {
      variant: "returned";
      ref: Id;
      number: number;
    }
  | {
      variant: "exhausted";
    }
  | {
      variant: "not_needed";
    };
