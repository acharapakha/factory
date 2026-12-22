import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The input of publication.plan.v1: one reviewed plan revision, bound by its digest.
 */
export interface ReviewedPlanRef {
  planId: Id;
  revision: Id;
  digest: Digest;
}
