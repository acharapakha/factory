import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * For an open step the route signals humanDesk.reportReceived.v1 with the committed publication keys. The workflow calls messaging.publishOwner.v1 for each report it judges, including report_while_checking. All retries use the same keys so the report is posted exactly once. Check the scoped command receipt and stored intent before publication. The outcome is a claim and cannot serve as verification evidence.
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
