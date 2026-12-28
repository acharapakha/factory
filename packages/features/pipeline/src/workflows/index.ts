// Entry "./workflows": WorkItemWorkflow with the types of its input, answers and queries.

/** Namespace for tests, so the worker registers none of these functions as a workflow. */
export * as decisions from "./decisions.ts";
export * as prWatch from "./pr-watch.ts";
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
export * as watch from "./watch.ts";
export { WorkItemWorkflow } from "./work-item.ts";
