/**
 * The stored judgment. Allocate reportSeq consecutively from one in judgment order for this step. A replay returns the original disposition and reportSeq. The workflow keeps the highest reportSeq it has handled, also across runs. A higher one is new, even when an earlier answer was lost. Any other is a redelivery and never starts a second verification. Only an accepted report starts verification.
 */
export interface RecordReportReceipt {
  disposition: "accepted" | "report_while_checking";
  reportSeq: number;
}
