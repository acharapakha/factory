import type { CommandId } from "../common/CommandId.ts";

/**
 * The local desk accepts only commandId and outcome (rule human-report-outcome). The earlier text and output fields remain in the HTTP description for compatibility. Both are refused before storage. Only the assigned owner can report, even after closure. The command stores the report and, while open, a signal in the same transaction.
 */
export interface HumanReportRequest {
  commandId: CommandId;
  outcome: "done" | "failed" | "unsure";
  text?: string;
  output?: string;
}
