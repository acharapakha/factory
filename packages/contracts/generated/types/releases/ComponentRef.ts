import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * An immutable component identity: what it is (kind, family), its human-readable version, and the digest of its exact bytes, with its source revision, provenance and the contracts it serves. The digest decides identity; an independently moving tag never stands in for it.
 */
export interface ComponentRef {
  kind: string;
  family: string;
  version: string;
  digest: Digest;
  sourceRevision: Id;
  provenanceRef: Id;
  contractRefs: Id[];
}
