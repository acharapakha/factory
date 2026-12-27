import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The live turn's most recent agent messages, oldest first, up to 64 KiB. These are untrusted statements, never proof. Show as plain text with controls escaped. There is no history. Between turns the turn is null and there are no messages.
 */
export interface RunOutput {
  projectId: ProjectId;
  runId: RunId;
  turn: number | null;
  asOf: Instant;
  /**
   * None means no text has arrived. Text means messages are available. Withheld means a scan found a possible secret. Unavailable means a scan could not be completed. In either case no further text is shown for this turn.
   */
  state: "none" | "text" | "withheld" | "unavailable";
  /**
   * Some messages were dropped or have left the window.
   */
  omitted: boolean;
  /**
   * @maxItems 100
   */
  messages: {
    sequence: number;
    at: Instant;
    text: string;
    /**
     * Only the beginning fits in 16 KiB.
     */
    cut: boolean;
  }[];
}
