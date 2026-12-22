/**
 * The run state reported alongside an attach grant or state change.
 */
export type AttachRunPhase =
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
  | "admitting";
