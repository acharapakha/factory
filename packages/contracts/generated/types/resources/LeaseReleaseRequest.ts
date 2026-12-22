import type { Id } from "../common/Id.ts";

/**
 * Input to lease.release.v1: release a held resource lease at its current generation, running any control-side reset.
 */
export interface LeaseReleaseRequest {
  leaseId: Id;
  generation: number;
  reason?: string;
}
