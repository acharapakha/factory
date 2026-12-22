import type { CommandId } from "../common/CommandId.ts";

/**
 * The project and step come from the request path. The route checks the authenticated principal against the stored assignee even after closure. Under the step row lock shared with recordStep, the route commits the report and its publication intent together. Every report is posted exactly once. For an open step the route signals reportReceived and the workflow posts each report it judges. For a report arriving after close the route stores late_report evidence and enqueues the post in its own transaction without signalling the workflow. Repeating the scoped command returns the original receipt.
 */
export interface HumanReportRequest {
  commandId: CommandId;
  outcome: "done" | "failed" | "unsure";
  text: string;
  output?: string;
}
