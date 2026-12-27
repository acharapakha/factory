import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The wait and deadlines the child has chosen, including waits with no notice.
 */
export interface StepProgress {
  scope: Scope;
  stepId: Id;
  workflowId: string;
  effectSeq: number;
  state: "with_human" | "verifying";
  nextCheckAt: Instant;
  nextReminderAt?: Instant;
}
