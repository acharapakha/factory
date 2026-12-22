import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The report route commits the assignee's report and publication intent together. It signals humanDesk.reportReceived.v1 once per reportId with the keys for messaging.publishOwner.v1. Check the scoped command receipt and stored intent before publication. The outcome is a claim and cannot serve as verification evidence.
 */
export interface HumanReportRef {
  projectId: ProjectId;
  stepId: Id;
  reportId: Id;
  outcome: "done" | "failed" | "unsure";
  commandKey: string;
  intentRef: Id;
  messageId: Id;
}
