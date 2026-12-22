import type { CommandId } from "../common/CommandId.ts";
import type { InputRef } from "../common/InputRef.ts";

/**
 * Propose opening a pull request between two branches with a stored body.
 */
export interface ProposeOpenPrInput {
  commandId: CommandId;
  headBranch: string;
  baseBranch: string;
  title: string;
  bodyRef: InputRef;
}
