import type { Id } from "../common/Id.ts";

/**
 * Whether the session sandbox was removed or was already absent.
 */
export interface TeardownResult {
  sessionId: Id;
  disposition: "removed" | "absent";
}
