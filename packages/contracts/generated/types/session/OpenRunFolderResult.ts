import type { RunId } from "../common/RunId.ts";

/**
 * Show the editor and warning on success or the reason on refusal.
 */
export interface OpenRunFolderResult {
  requestId: string;
  answer:
    | {
        variant: "opened";
        runId: RunId;
        editor: string;
        warning: string;
      }
    | {
        variant: "refused";
        reason: string;
      };
}
