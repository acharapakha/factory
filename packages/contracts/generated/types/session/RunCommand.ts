import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Latest observed workspace command of the live turn. Null snapshot means no command observed yet. Null end means running at the last observation. Updates can be lost. There is no history.
 */
export interface RunCommand {
  projectId: ProjectId;
  runId: RunId;
  turn: number | null;
  snapshot: {
    startedAt: Instant;
    /**
     * Consecutive observed milliseconds with negligible CPU use and no writes or output. Zero means activity was seen. Absent when activity is unknown.
     */
    idleMs?: number;
    view:
      | {
          /**
           * A scan found a possible protected value.
           */
          variant: "withheld";
        }
      | {
          /**
           * The host could not check the text.
           */
          variant: "unavailable";
        }
      | {
          variant: "visible";
          command: string;
          /**
           * Latest lines in print order. Empty without cut or partial means nothing printed yet.
           *
           * @maxItems 20
           */
          lines: string[];
          /**
           * Earlier output was omitted.
           */
          cut: boolean;
          /**
           * Still waiting for the end of a line.
           */
          partial: boolean;
        };
    end: {
      reason:
        | "exited"
        | "memory_limit"
        | "time_limit"
        | "idle"
        | "output_limit"
        | "cancelled"
        | "container_lost"
        | "unknown";
      exitCode: number | null;
      durationMs: number;
    } | null;
  } | null;
}
