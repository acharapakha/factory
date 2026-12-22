import type { CommandId } from "../common/CommandId.ts";
import type { InputRef } from "../common/InputRef.ts";

/**
 * Propose pushing a stored revision to a branch.
 */
export interface ProposeGitPushInput {
  commandId: CommandId;
  revisionRef: InputRef;
  branch: string;
}
