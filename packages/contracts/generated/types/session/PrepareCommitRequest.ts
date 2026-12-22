import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { LogicalTurn } from "../common/LogicalTurn.ts";

/**
 * After ingestion, verify the live reservation, sealed completion, original batch, workspace, consumed deliveries, staged requests and accepted evidence. Prepare the checkpoint once per logical turn under the current fence. Return its stable checkpoint ID and use journalRef as outcomeRef. Recheck the seal and authorization at commit.
 */
export interface PrepareCommitRequest {
  logicalTurn: LogicalTurn;
  fence: Fence;
  batchId: Id;
  journalRef: Id;
  journalDigest: Digest;
}
