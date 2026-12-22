import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SettingsKey } from "../settings/SettingsKey.ts";

/**
 * Input to settings.recordItemExtension.v1: record a cited per-item settings extension. requestId is the key that keeps a repeated request one request.
 */
export interface ItemExtensionRequest {
  requestId: Id;
  projectId: ProjectId;
  itemId: ItemId;
  extensionKey: SettingsKey;
  valueRef: Id;
  citationRef: Id;
}
