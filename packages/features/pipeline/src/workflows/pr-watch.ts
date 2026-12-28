// What the factory does next with an open pull request, from what was seen on it. Pure.

/** What was seen on the pull request. */
export interface SeenPullRequest {
  /** `commit` is the commit of the branch that was merged, not the one that the merge made on the target branch. */
  readonly state:
    | { readonly variant: "open" }
    | { readonly variant: "closed" }
    | { readonly variant: "merged"; readonly commit: string };
  /** The commit that its branch ends on. */
  readonly head: string;
  /** `behind` only where the rules require an up-to-date branch. */
  readonly mergeable: "yes" | "conflict" | "behind" | "unknown";
  /** The required checks. */
  readonly checks: "passed" | "failed" | "running" | "unknown";
  readonly review: "enough" | "missing" | "changes_requested" | "unknown";
}

/** How the project merges: the factory, directly or through the queue, or somebody outside. */
export type MergeWay = "direct" | "queue" | "external";

/** Why the factory stops watching without an acceptance. */
export const STOP_REASONS = ["pr_closed", "pr_merged_other_commit", "pr_pushed_by_other"] as const;

export type NextStep =
  | { readonly step: "accept" }
  | { readonly step: "stop"; readonly reason: (typeof STOP_REASONS)[number] }
  | { readonly step: "join" }
  | { readonly step: "return" }
  | { readonly step: "merge" }
  | { readonly step: "wait"; readonly for: "checks" | "review" | "changes" | "host" | "outside" };

/** The one next step. `published` is the commit that the factory pushed. The first rule that applies counts. */
export function nextStep(seen: SeenPullRequest, published: string, way: MergeWay): NextStep {
  const { state, head, mergeable, checks, review } = seen;
  if (state.variant === "merged")
    return state.commit === published ? { step: "accept" } : { step: "stop", reason: "pr_merged_other_commit" };
  if (state.variant === "closed") return { step: "stop", reason: "pr_closed" };
  if (head !== published) return { step: "stop", reason: "pr_pushed_by_other" };
  if (mergeable === "conflict" || mergeable === "behind") return { step: "join" };
  if (checks === "failed") return { step: "return" };
  // Only known facts lead to a merge.
  if (mergeable === "yes" && checks === "passed" && review === "enough" && (way === "direct" || way === "queue"))
    return { step: "merge" };
  if (checks === "running") return { step: "wait", for: "checks" };
  if (review === "missing") return { step: "wait", for: "review" };
  if (review === "changes_requested") return { step: "wait", for: "changes" };
  if (mergeable === "unknown" || checks === "unknown" || review === "unknown") return { step: "wait", for: "host" };
  return { step: "wait", for: "outside" };
}
