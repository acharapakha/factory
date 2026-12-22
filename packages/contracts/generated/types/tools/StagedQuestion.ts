import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * Receipt for a staged question. The reserved question message ID is its ask ID.
 */
export interface StagedQuestion {
  requestIdentity: RequestIdentity;
  disposition: "staged";
  askId: Id;
}
