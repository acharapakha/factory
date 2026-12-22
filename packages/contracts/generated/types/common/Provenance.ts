import type { ActorRef } from "../common/ActorRef.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { Labels } from "../common/Labels.ts";

/**
 * Where content came from. Unknown provenance is untrusted; derived content keeps its parents' labels.
 */
export interface Provenance {
  provenanceId: Id;
  sourceKind: string;
  connectorInstanceId?: Id;
  sourceObjectId?: Id;
  sourceRevision?: Id;
  authorshipProofRef?: Id;
  producer: ActorRef;
  parentRefs: Id[];
  observedAt: Instant;
  labels: Labels;
}
