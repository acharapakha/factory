/**
 * One observation of an executed turn. Sequence starts at one for each turn. The elapsed time and number of calls are cumulative for that turn. A null tool on a tool row means an unknown tool.
 */
export interface ActivityRow {
  sequence: number;
  elapsedMs: number;
  phase: "turn" | "tool";
  /**
   * A short name from the tools enabled for this turn. Known names are read_file, write_file, edit_file, search, run, handoff, handoff_reasons, checkpoint, evidence_read, get_work_context, pipeline_read and record_evidence. Always null on turn rows.
   */
  tool: string | null;
  status: "working" | "finished" | "denied" | "error" | "limit" | "interrupted";
  /**
   * Number assigned at call start within the turn, repeated at completion. Null on turn rows.
   */
  call: number | null;
  callCount: number;
}
