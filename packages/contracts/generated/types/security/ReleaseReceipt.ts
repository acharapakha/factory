import type { ActorRef } from "../common/ActorRef.ts";
import type { Destination } from "../common/Destination.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * The immutable record of a reviewed copy's release: the exact payload, bound to its destination and audience (the receipt's audience is the destination's: rule release-receipt-bound in src/rules.ts). The source keeps its labels; release never transfers the source's permissions.
 */
export interface ReleaseReceipt {
  payloadDigest: Digest;
  destination: Destination;
  audience: Digest;
  approver: ActorRef;
  policyRevision: Id;
  sourceLabels: Labels;
}
