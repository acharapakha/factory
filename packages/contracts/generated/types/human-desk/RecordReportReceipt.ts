/**
 * The stored judgment and its one-based sequence among judged reports for the step. Allocate consecutively in judgment order. A retry returns the original sequence and disposition so reportHistory counts a report once even across workflow runs.
 */
export interface RecordReportReceipt {
  disposition: "accepted" | "report_while_checking";
  reportSeq: number;
}
