import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * A request a turn has staged but not yet published. Its identity, input digest, proposal and originating fence never change; adoption by a replacement attempt only records the adopting fence, which is newer than every earlier fence of the same run (rule fence-advances in src/rules.ts; checkStagedAdoption compares a stored row with its adopted form). Posting or abandonment keeps the row for the retry horizon.
 */
export interface StagedRequest {
  requestIdentity: RequestIdentity;
  inputDigest: Digest;
  proposalRef: Id;
  state: "staged" | "posted" | "abandoned";
  originatingFence: Fence;
  adoptedFence?: Fence;
  dispositionRef?: Id;
}
