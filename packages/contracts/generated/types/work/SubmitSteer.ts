import type { Id } from "../common/Id.ts";
import type { DeskTarget } from "../human-desk/DeskTarget.ts";

/**
 * Confirm exact text or a pinned draft through the last pipeline sequence reviewed.
 */
export type SubmitSteer =
  | {
      variant: "direct";
      target: DeskTarget;
      text: string;
      reviewedThrough: number;
      supersedes?: Id;
    }
  | {
      variant: "relay";
      draftId: Id;
      draftRevision: Id;
      reviewedThrough: number;
      supersedes?: Id;
    };
