import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * The result of releases.haltSelection.v1: the recorded halt and the pointer revision it set.
 */
export interface HaltRecord {
  haltRecordId: Id;
  pointerRevision: number;
  haltedAt: Instant;
}
