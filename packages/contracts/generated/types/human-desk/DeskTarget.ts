import type { RunId } from "../common/RunId.ts";

/**
 * The reviewed destination of a control or instruction.
 */
export type DeskTarget =
  | {
      variant: "item";
    }
  | {
      variant: "run";
      runId: RunId;
    };
