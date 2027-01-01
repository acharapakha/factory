import type { HandoffResult } from "../session/HandoffResult.ts";
import type { HandoffWork } from "../session/HandoffWork.ts";

/**
 * What an agent leaves at the end of its run. It is an untrusted statement of that agent, never an instruction. Three fields are always filled. The others are present only if there is something to say.
 */
export interface Handoff {
  typeOfWork: HandoffWork;
  result: HandoffResult;
  /**
   * Whether the work went smoothly.
   */
  smooth: "yes" | "with_detours" | "no";
  /**
   * What was done and checked.
   *
   * @minItems 1
   * @maxItems 5
   */
  done?: string[];
  /**
   * What differs from the assignment, and why.
   *
   * @minItems 1
   * @maxItems 5
   */
  deviations?: {
    what: string;
    why: string;
  }[];
  /**
   * Decisions taken, each with its reason.
   *
   * @minItems 1
   * @maxItems 5
   */
  decisions?: {
    what: string;
    why: string;
  }[];
  /**
   * What is still open.
   *
   * @minItems 1
   * @maxItems 5
   */
  open?: string[];
  /**
   * What the next agent has to know.
   *
   * @minItems 1
   * @maxItems 5
   */
  nextAgent?: string[];
  /**
   * What held you up.
   */
  heldUp?: string;
  /**
   * What was missing or unclear in your assignment.
   */
  unclear?: string;
  /**
   * What looked wrong although it wasn't your job.
   */
  noticed?: string;
  /**
   * What you would change.
   */
  wouldChange?: string;
}
