import type { Id } from "../common/Id.ts";

/**
 * The input of releases.freeze.v1: freeze a proposed release at its expected revision.
 */
export interface FreezeRequest {
  releaseId: Id;
  expectedRevision: number;
}
