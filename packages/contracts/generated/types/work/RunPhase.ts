/**
 * State of the run machine, or unknown when the reader has no reliable state.
 */
export type RunPhase =
  | "requested"
  | "provisioning"
  | "suspended"
  | "idle"
  | "failed"
  | "in_turn"
  | "awaiting_approval"
  | "awaiting_input"
  | "recovering"
  | "stopping"
  | "stopped"
  | "cancelled"
  | "superseded"
  | "attached"
  | "completed"
  | "admitting"
  | "unknown"
  | (string & {});
