import type { PublicationPlan } from "../ship/PublicationPlan.ts";

/**
 * A plan to publish the change for review, or no publication for this request.
 */
export type PublicationAnswer =
  | {
      variant: "planned";
      plan: PublicationPlan;
    }
  | {
      variant: "not_now";
    };
