import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input that starts the child workflow humanDesk.HumanStepWorkflow.v1 for one human-only step. Target, recipe, instructions and assignee live on the durable step row, not in Temporal history.
 */
export interface HumanStepStart {
  stepId: Id;
  scope: Scope;
}
