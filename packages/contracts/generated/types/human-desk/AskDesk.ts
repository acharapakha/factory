import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Open a prompt in the selected conversation. Drafting does not confirm an instruction.
 */
export interface AskDesk {
  text: string;
  runId?: RunId;
  replyTo?: Id;
  intent: "question" | "status" | "draft_steer";
}
