import type { DeskTarget } from "../human-desk/DeskTarget.ts";

/**
 * Cancel the reviewed item or run.
 */
export interface CancelWork {
  target: DeskTarget;
  reason?: string;
}
