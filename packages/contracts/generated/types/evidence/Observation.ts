import type { Content } from "../../../src/generics.ts";
import type { ActorRef } from "../common/ActorRef.ts";
import type { Causation } from "../common/Causation.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { EvidenceBody } from "../evidence/EvidenceBody.ts";

/**
 * One piece of evidence. The trusted host or gateway allocates evidenceId before accepting it; producer, causation, observation time and labels are kept as they were across buffering, and ingestion compares the digest under that identity. Only the factory's trusted machine actors (service, instance, connector) may record an observed fact, and only for itself; a claim by any other actor, or relayed for one, stays reported (rule observation-origin). schemaId names the producing feature's observation schema.
 */
export interface Observation {
  projectId: ProjectId;
  evidenceId: Id;
  producer: ActorRef;
  causation: Causation;
  observedAt: Instant;
  schemaId: string;
  digest: Digest;
  classification: "observed" | "reported";
  content: Content<EvidenceBody, "urn:factory:evidence:EvidenceBody:1">;
}
