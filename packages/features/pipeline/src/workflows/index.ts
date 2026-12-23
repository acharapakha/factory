// Entry "./workflows": WorkItemWorkflow with the types of its input, answers and queries.

/** The pure choices behind the workflow. A namespace, so the worker registers none of them as a workflow. */
export * as decisions from "./decisions.ts";
export { END_REASONS } from "./reasons.ts";
export {
  type Approval,
  type ShipPhase,
  type StagePlan,
  type TaskPlan,
  WORK_ITEM_CURSOR_QUERY,
  WORK_ITEM_STATE_QUERY,
  type WorkflowCursor,
  type WorkItemInput,
  type WorkItemResult,
  type WorkItemSnapshot,
  type WorkItemStart,
  type WorkItemState,
} from "./types.ts";
export { WorkItemWorkflow } from "./work-item.ts";
