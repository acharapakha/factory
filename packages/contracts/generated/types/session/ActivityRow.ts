import type { TurnSeq } from "../common/TurnSeq.ts";

/**
 * One observation of an executed turn. Sequence starts at one for each turn. The elapsed time and number of calls are cumulative for that turn. A null tool on a tool row means an unknown tool.
 */
export interface ActivityRow {
  sequence: number;
  elapsedMs: number;
  turn: TurnSeq;
  role: "writer" | "reviewer";
  phase: "turn" | "tool";
  tool:
    | "read_file"
    | "write_file"
    | "edit_file"
    | "search"
    | "run"
    | "evidence_read"
    | "get_work_context"
    | "pipeline_read"
    | "record_evidence"
    | null;
  status: "working" | "finished" | "denied" | "error" | "limit" | "interrupted";
  callCount: number;
}
