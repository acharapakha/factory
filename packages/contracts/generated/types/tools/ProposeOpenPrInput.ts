import type { CommandId } from "../common/CommandId.ts";
import type { InputRef } from "../common/InputRef.ts";
import type { GitBranchName } from "../tools/GitBranchName.ts";

/**
 * Propose opening a pull request between two branches with a stored body.
 */
export interface ProposeOpenPrInput {
  commandId: CommandId;
  headBranch: GitBranchName;
  baseBranch: GitBranchName;
  title: string;
  bodyRef: InputRef;
}
