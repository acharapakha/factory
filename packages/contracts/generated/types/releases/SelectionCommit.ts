import type { SelectionPointer } from "../releases/SelectionPointer.ts";

/**
 * The result of releases.commitSelection.v1: the committed pointer, or a conflict with the current revision, which forces a new assessment.
 */
export type SelectionCommit =
  | {
      variant: "committed";
      pointer: SelectionPointer;
    }
  | {
      variant: "conflict";
      currentPointerRevision: number;
    };
