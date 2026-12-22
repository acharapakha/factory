import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The committed ask's spawn intent, keyed by its turn request identity and ladder step.
 */
export interface SpawnRequestedSignal {
  requestIdentity: RequestIdentity;
  ladderStep: 0 | 1 | 2 | 3;
  askId: Id;
  stageId: Id;
  targetRole: Id;
}
