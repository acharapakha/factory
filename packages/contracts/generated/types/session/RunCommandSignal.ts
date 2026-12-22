import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";

/**
 * An authorized stop, cancel or resume forwarded to the run. The optional reason is a reference to the recorded reason.
 */
export interface RunCommandSignal {
  kind: "stop" | "cancel" | "resume";
  commandId: CommandId;
  reason?: Id;
}
