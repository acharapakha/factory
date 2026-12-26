// Entry "./temporal": typed activity, child-workflow, signal and Update references (names and
// types only, safe in workflow code). Imports no validators or runtime dependencies.
export * from "../documents/temporal.ts";

/** The task queue of workflows and control activities. */
export const CONTROL_QUEUE = "control";

/** Longest usable wait for a reported quota reset, including margin beyond a seven-day window. */
export const MAX_REPORTED_QUOTA_WAIT_MS = 8 * 24 * 60 * 60 * 1000;

/** Use the granted host for execution, the provisioning host for teardown and the binding's poll host for quota. */
export function hostQueue(hostId: string): string {
  return `run.${hostId}`;
}
