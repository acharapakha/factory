import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * Receipt for a message staged under a turn's request identity and posted only on turn commit.
 */
export interface StagedMessage {
  requestIdentity: RequestIdentity;
  disposition: "staged";
}
