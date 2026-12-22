import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The signal releases.revoked.v1: a component, by digest, is revoked in a scope from a time on, with the manifests that contain it.
 */
export interface ReleaseRevoked {
  revocationId: Id;
  componentDigest: Digest;
  scope: Scope;
  effectiveAt: Instant;
  affectedManifestRefs: Id[];
}
