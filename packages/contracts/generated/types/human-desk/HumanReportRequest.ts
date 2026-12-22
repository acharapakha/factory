import type { CommandId } from "../common/CommandId.ts";

/**
 * The report route checks the authenticated principal against the stored assignee even after closure. Under the same step row lock as recordStep it stores a report for an already closed step as late_report evidence without signalling the workflow. The project and step come from the request path. Repeating the scoped command returns the original receipt.
 */
export interface HumanReportRequest {
  commandId: CommandId;
  outcome: "done" | "failed" | "unsure";
  text: string;
  output?: string;
}
