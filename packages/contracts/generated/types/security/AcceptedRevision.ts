import type { ActorRef } from "../common/ActorRef.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * An independent, digest-bound integrity decision on one revision, so a gate need not repeat it. It clears no label for any reader, successor context or later disclosure.
 */
export interface AcceptedRevision {
  revisionRef: Id;
  revisionDigest: Digest;
  integrityDecisionRef: Id;
  approver: ActorRef;
  policyRevision: Id;
  evidenceRefs: Id[];
}
