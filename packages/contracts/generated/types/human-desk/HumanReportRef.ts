import type { Id } from "../common/Id.ts";

/**
 * The signal humanDesk.reportReceived.v1: a person's report on a human step, by reference, with the outcome they reported. A report is an assertion; only verification ends the step.
 */
export interface HumanReportRef {
  stepId: Id;
  reportId: Id;
  outcome: "done" | "failed" | "unsure";
}
