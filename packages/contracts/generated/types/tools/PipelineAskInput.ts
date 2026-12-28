import type { Id } from "../common/Id.ts";
import type { InputRef } from "../common/InputRef.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Stage a blocking question for one run, one role or an authorized human. A requested deadline can shorten an agent's wait. For owner questions the server sets the wait time. The writer supplies two to six choices and recommends one by position (o1 through o6).
 */
export interface PipelineAskInput {
  to:
    | {
        variant: "role";
        role: Id;
      }
    | {
        variant: "run";
        runId: RunId;
      }
    | {
        variant: "human";
      };
  question: string;
  /**
   * @maxItems 64
   */
  options?: string[];
  deadlineMs?: number;
  /**
   * @maxItems 32
   */
  refs?: InputRef[];
  requestHandle?: Id;
  recommendedOptionId?: string;
}
