import type { Id } from "../common/Id.ts";

/**
 * Invalidate one entry and read it again under current authorization.
 */
export interface DeskEntryChangedEvent {
  entryId: Id;
  revision: Id;
}
