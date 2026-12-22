import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * Verify the live reservation before replay. Return the first command on an identical retry under the same logical turn and fence. Changed input for that pair conflicts. After adoption keep the turn and its checkpoint ID, issue the command under the new fence and reject the old fence with attempt_superseded. After ingestion verify the sealed completion, original batch, workspace, consumed deliveries, staged requests and accepted evidence. Use journalRef as outcomeRef. Recheck the seal and authorization at commit.
 */
export interface PrepareCommitRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  batchId: Id;
  journalRef: Id;
  journalDigest: Digest;
}
