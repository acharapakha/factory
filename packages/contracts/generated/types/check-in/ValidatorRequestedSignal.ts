import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * A request for one read-only validator task against an immutable assessment snapshot, with its absolute deadline.
 */
export interface ValidatorRequestedSignal {
  projectId: ProjectId;
  itemId: ItemId;
  triggerId: Id;
  inputRef: Id;
  inputDigest: Digest;
  deadline: Instant;
}
