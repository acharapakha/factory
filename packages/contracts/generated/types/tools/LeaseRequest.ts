import type { Id } from "../common/Id.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * A run's request to hold resources. The lease owner is a run; requestId keeps a repeated acquisition one request.
 */
export interface LeaseRequest {
  requestId: Id;
  runId: RunId;
  /**
   * @minItems 1
   */
  resourceIds: Id[];
  priority: number;
  ttlMs: number;
  waitMode: "wait" | "no_wait";
}
