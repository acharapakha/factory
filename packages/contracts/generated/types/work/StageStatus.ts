/**
 * State of the stage_traversal machine, or unknown when the reader has no reliable state.
 */
export type StageStatus =
  | "pending"
  | "resolving_runtime"
  | "planning"
  | "running"
  | "blocked_runtime"
  | "gating"
  | "exited"
  | "unknown"
  | (string & {});
