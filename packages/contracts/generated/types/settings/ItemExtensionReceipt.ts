import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * Result of settings.recordItemExtension.v1: the recorded extension ID, revision and timestamp.
 */
export interface ItemExtensionReceipt {
  extensionId: Id;
  revision: number;
  recordedAt: Instant;
}
