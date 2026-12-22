import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The receipt for a staged check-in report: one report per trigger and revision, staged under the turn's request identity and published only by the turn's commit.
 */
export interface StagedReportReceipt {
  requestIdentity: RequestIdentity;
  triggerId: Id;
  revision: number;
  disposition: "staged";
}
