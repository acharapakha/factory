import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { ActivityRow } from "../session/ActivityRow.ts";
import type { RunPhase } from "../work/RunPhase.ts";

/**
 * The run's stored phase and the latest observations of its current turn, oldest first. Use asOf, the server time of this snapshot, to measure time since startedAt. Before and between turns there are no rows. A stale producer can resume with newer observations.
 */
export interface RunActivity {
  projectId: ProjectId;
  runId: RunId;
  /**
   * Null exactly at generation zero, before the first attempt.
   */
  attemptId: string | null;
  generation: number;
  phase: RunPhase;
  turn: number | null;
  /**
   * The assigned role when known. Current roles are writer, reviewer and researcher.
   */
  role: string | null;
  /**
   * When execution of this turn began, if known.
   */
  startedAt: string | null;
  asOf: Instant;
  freshness: "absent" | "running" | "stale" | "finished";
  /**
   * @maxItems 200
   */
  rows: ActivityRow[];
}
