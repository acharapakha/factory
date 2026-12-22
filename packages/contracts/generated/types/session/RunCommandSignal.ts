import type { Id } from "../common/Id.ts";

/**
 * Forwards an authorized stop, cancel or resume with the owner's scoped commandKey. Only a non-command cancel carries causeRef instead. Exactly one identity is required. The optional reason references the recorded reason.
 */
export interface RunCommandSignal {
  kind: "stop" | "cancel" | "resume";
  commandKey?: string;
  causeRef?: Id;
  reason?: Id;
}
