// Entry "./temporal": typed activity, child-workflow, signal and Update references (names and
// types only, safe in workflow code). Imports no validators or runtime dependencies.
export * from "../documents/temporal.ts";

/** The task queue of workflows and control activities. */
export const CONTROL_QUEUE = "control";

/** The task queue of one runner host: its worker listens here and a run sends its host activities here. */
export function hostQueue(hostId: string): string {
  return `run.${hostId}`;
}
