import type { StreamSnapshot } from "../events/StreamSnapshot.ts";
import type { DeskEntry } from "../human-desk/DeskEntry.ts";

/**
 * A snapshot of the inbox, newest updates first.
 */
export interface DeskPage {
  snapshot: StreamSnapshot;
  /**
   * @maxItems 100
   */
  entries: DeskEntry[];
  next?: string;
}
