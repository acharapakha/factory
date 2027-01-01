import type { Id } from "../common/Id.ts";

/**
 * Remove the text of one handoff for good. It is then no longer shown or found.
 */
export interface RemoveHandoff {
  handoffId: Id;
}
