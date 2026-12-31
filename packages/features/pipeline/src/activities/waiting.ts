import type { ItemState, TaskState } from "@acharapakha/factory-domain/work";

/** The workflow's query for its state. */
export const ITEM_STATE = "pipeline.state.v1";

/** The part of that state that says what the item waits for. */
export interface WaitingState {
  readonly effectSeq: number;
  readonly nextStageId: string;
  readonly item: Pick<ItemState, "tag">;
  readonly tasks: Readonly<Record<string, TaskState>>;
  readonly runs: Readonly<Record<string, string>>;
  readonly stoppedRuns: readonly string[];
  readonly approval: { readonly approvalId: string; readonly state: string } | null;
  readonly awaitedEvidence: string | null;
  readonly workDefinition: { readonly typeId: string };
}

/**
 * The approval, human steps, runs and research direction that a running item waits for, by its own word. Null when there
 * are none, or when it is held on purpose: paused, parked, stopped or out of quota.
 */
export function waitsOf(state: WaitingState) {
  const { item, tasks, runs, stoppedRuns, approval, awaitedEvidence, workDefinition } = state;
  const states = Object.values(tasks);
  if (item.tag !== "running" || stoppedRuns.length || states.some(({ tag }) => tag === "waiting_quota")) return null;
  const approvalId = approval?.state === "pending" || approval?.state === "approved" ? approval.approvalId : null;
  const stepIds = states.flatMap((task) => (task.tag === "waiting_human_step" ? [task.stepId] : []));
  const runIds = Object.keys(runs);
  const direction = awaitedEvidence !== null && workDefinition.typeId === "research" && state.nextStageId === "brief";
  return approvalId || stepIds.length || runIds.length || direction
    ? { approvalId, ...(approval?.state === "approved" && { approved: true }), stepIds, runIds, direction }
    : null;
}
