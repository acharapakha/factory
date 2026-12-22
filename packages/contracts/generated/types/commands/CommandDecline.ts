import type { Id } from "../common/Id.ts";
import type { ProblemCode } from "../common/ProblemCode.ts";

/**
 * Why the consumer of an accepted command declined it (a stale precondition, an invalid transition or a closed target), and the recovery it permits: a reference to it, or explicitly none. Content-free, so a machine receipt carries it too.
 */
export interface CommandDecline {
  code: ProblemCode;
  recovery:
    | {
        variant: "ref";
        recoveryRef: Id;
      }
    | {
        variant: "none";
      };
}
