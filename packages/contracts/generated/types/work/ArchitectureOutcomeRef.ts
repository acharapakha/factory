import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The result of knowledge.recordAdr.v1: the recorded outcome's identity and revision, bound by its manifest digest.
 */
export interface ArchitectureOutcomeRef {
  outcomeId: Id;
  revision: Id;
  manifestDigest: Digest;
  adrRef?: Id;
}
