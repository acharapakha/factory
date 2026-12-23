import type { Id } from "../common/Id.ts";

/**
 * What became of joining a finished change with a target branch that moved before the push. A joined change is a new commit: it needs a new plan, assessment and approval. Return the first answer on retry.
 */
export type BaseJoin =
  | {
      variant: "joined";
      headRevision: Id;
      baseRevision: Id;
    }
  | {
      variant: "unmoved";
    }
  | {
      variant: "refused";
      reason: Id;
    };
