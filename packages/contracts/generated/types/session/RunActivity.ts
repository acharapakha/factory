import type { AttemptId } from "../common/AttemptId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { ActivityRow } from "../session/ActivityRow.ts";
import type { RunPhase } from "../work/RunPhase.ts";

/**
 * The run's stored phase and the latest observations of its current turn, oldest first. Before and between turns there are no rows. A stale producer can resume with newer observations.
 */
export interface RunActivity {
  projectId: ProjectId;
  runId: RunId;
  attemptId: AttemptId;
  generation: number;
  phase: RunPhase;
  turn: number | null;
  role: "writer" | "reviewer" | null;
  /**
   * When execution of this turn began, if known.
   */
  startedAt: string | null;
  freshness: "absent" | "running" | "stale" | "finished";
  /**
   * @maxItems 200
   */
  rows: ActivityRow[];
}
