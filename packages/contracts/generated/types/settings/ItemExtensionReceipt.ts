import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The recorded extension and the verified edge, increment and citation from the stored command.
 */
export interface ItemExtensionReceipt {
  commandKey: string;
  projectId: ProjectId;
  itemId: ItemId;
  edgeId: string;
  extraTraversals: number;
  citationRef: Id;
  extensionId: Id;
  revision: number;
  recordedAt: Instant;
}
