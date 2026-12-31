import type { IntakeState, ItemState, TaskState } from "@acharapakha/factory-domain/work";

/** The workflow's query for its state. */
export const ITEM_STATE = "pipeline.state.v1";

/** The part of that state that says what the item waits for. */
export interface WaitingState {
  readonly item: Pick<ItemState, "tag">;
  readonly intake: Pick<IntakeState, "tag">;
  readonly admission?: object;
  readonly tasks: Readonly<Record<string, TaskState>>;
  readonly runs: Readonly<Record<string, string>>;
  readonly stoppedRuns: readonly string[];
  readonly approval: { readonly approvalId: string; readonly state: string } | null;
  readonly awaitedEvidence: string | null;
  readonly workDefinition: { readonly typeId: string };
}

/**
 * What an open item waits for that comes from outside its own workflow, by its own word. Null when there is nothing, or
 * when it is held on purpose: paused, parked, stopped or out of quota. Its own timers and calls always end by themselves.
 */
export function waitsOf(state: WaitingState) {
  const { item, intake, admission, tasks, runs, stoppedRuns, approval, awaitedEvidence } = state;
  const states = Object.values(tasks);
  const working = item.tag === "running";
  const received = item.tag === "received";
  if (!working && !received && item.tag !== "stopping") return null;
  if (stoppedRuns.length || states.some(({ tag }) => tag === "waiting_quota")) return null;
  const waits = {
    approvalId: working && approval?.state === "pending" ? approval.approvalId : null,
    stepIds: working ? states.flatMap((task) => (task.tag === "waiting_human_step" ? [task.stepId] : [])) : [],
    runIds: Object.keys(runs),
    direction: working && awaitedEvidence !== null && state.workDefinition.typeId === "research",
    /** The signal that starts the item never came. A held item has had it and waits for an access. */
    intake: received && intake.tag === "observed" && !admission,
  };
  return Object.values(waits).some((wait) => (Array.isArray(wait) ? wait.length : wait)) ? waits : null;
}
