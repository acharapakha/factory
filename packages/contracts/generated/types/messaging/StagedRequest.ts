import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * A request a turn has staged but not yet published. Its identity, input digest, proposal and originating fence never change. adoptedFences is the append-only history of the fences that adopted it, oldest first, the last one current: each adoption is by another attempt than every earlier fence, never by a run the row has left, and within the current run by a higher generation (rule fence-advances in src/rules.ts; checkStagedAdoption compares a stored row with its adopted form). Posting or abandonment keeps the row for the retry horizon.
 */
export interface StagedRequest {
  requestIdentity: RequestIdentity;
  inputDigest: Digest;
  proposalRef: Id;
  state: "staged" | "posted" | "abandoned";
  originatingFence: Fence;
  adoptedFences: Fence[];
  dispositionRef?: Id;
}
