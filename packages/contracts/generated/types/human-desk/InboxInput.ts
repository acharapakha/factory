import type { Id } from "../common/Id.ts";

/**
 * Read open entries or all history. Page size defaults to 25.
 */
export interface InboxInput {
  state?: "open" | "all";
  limit?: number;
  cursor?: string;
  snapshotId?: Id;
}
