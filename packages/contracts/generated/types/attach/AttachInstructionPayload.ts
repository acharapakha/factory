import type { Id } from "../common/Id.ts";

/**
 * A verbatim owner instruction for a run under interactive attach control.
 */
export interface AttachInstructionPayload {
  auditId: Id;
  text: string;
}
