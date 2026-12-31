import type { ItemState, TaskState } from "@acharapakha/factory-domain/work";

/** The workflow's query for its state. */
export const ITEM_STATE = "pipeline.state.v1";

/** The part of that state that says what the item waits for. */
export interface WaitingState {
  readonly item: Pick<ItemState, "tag">;
  readonly tasks: Readonly<Record<string, TaskState>>;
  readonly runs: Readonly<Record<string, string>>;
  readonly stoppedRuns: readonly string[];
  readonly approval: { readonly approvalId: string; readonly state: string } | null;
}

/**
 * The approval, human steps and runs that a running item waits for, by its own word. Null when there are none, or when
 * it is held on purpose: paused, parked, stopped or out of quota.
 */
export function waitsOf({ item, tasks, runs, stoppedRuns, approval }: WaitingState) {
  const states = Object.values(tasks);
  if (item.tag !== "running" || stoppedRuns.length || states.some(({ tag }) => tag === "waiting_quota")) return null;
  const approvalId = approval?.state === "pending" ? approval.approvalId : null;
  const stepIds = states.flatMap((task) => (task.tag === "waiting_human_step" ? [task.stepId] : []));
  const runIds = Object.keys(runs);
  return approvalId || stepIds.length || runIds.length ? { approvalId, stepIds, runIds } : null;
}
