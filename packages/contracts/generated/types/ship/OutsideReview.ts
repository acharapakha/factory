/**
 * Whether the approved pull request merged outside the factory, still needs a review, or can go through normal dispatch.
 */
export type OutsideReview = "merged" | "wait" | "go_on";
