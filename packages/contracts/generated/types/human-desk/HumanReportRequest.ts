import type { CommandId } from "../common/CommandId.ts";

/**
 * Request body for POST /v1/projects/{projectId}/human-steps/{id}/reports: the assignee's typed report with optional pasted output and a scoped commandId.
 */
export interface HumanReportRequest {
  commandId: CommandId;
  outcome: "done" | "failed" | "unsure";
  text: string;
  output?: string;
}
