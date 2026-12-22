import type { DeskTarget } from "../human-desk/DeskTarget.ts";

/**
 * Resume the reviewed item or run.
 */
export interface ResumeWork {
  target: DeskTarget;
}
