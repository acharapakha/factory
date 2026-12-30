/**
 * Whether the pull request merged outside the factory, still needs a review, conflicts with its target, or can go through normal dispatch.
 */
export type OutsideReview = "merged" | "wait" | "go_on" | "conflict";
