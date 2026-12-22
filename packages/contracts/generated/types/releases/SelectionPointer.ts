import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Which manifest a channel of a scope selects, at a revision that every change compares and sets. A canary pointer names its experiment.
 */
export type SelectionPointer =
  | {
      variant: "stable";
      scope: Scope;
      revision: number;
      releaseId: Id;
      manifestRef: Id;
    }
  | {
      variant: "canary";
      scope: Scope;
      revision: number;
      releaseId: Id;
      manifestRef: Id;
      experimentId: Id;
    };
