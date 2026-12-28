import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

export interface MainVerificationRequest {
  projectId: ProjectId;
  itemId: ItemId;
  traversalId: Id;
  revisionRef: Id;
}
