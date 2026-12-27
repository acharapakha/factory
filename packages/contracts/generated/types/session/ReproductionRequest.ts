import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Run the one test sealed for this traversal on its original revision.
 */
export interface ReproductionRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  hostId: Id;
  repository: string;
  resultDigest: Digest;
}
