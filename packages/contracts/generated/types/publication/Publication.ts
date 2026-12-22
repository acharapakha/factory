import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The publication of a reviewed plan revision to a work-source target. Each node and relationship maps under its stable external identity (project, target, plan, logical ID), which survives revisions; the mapping's target and plan are the publication's and no two logical IDs share an external object (rule publication-mapping-bound in src/rules-work.ts). A node is verified only when its mapping records the verified digest (rule publication-readiness).
 */
export interface Publication {
  publicationId: Id;
  planId: Id;
  reviewedRevision: Id;
  targetRef: Id;
  operationId: Id;
  nodeMappings: {
    projectId: ProjectId;
    targetRef: Id;
    planId: Id;
    nodeId: Id;
    externalId: Id;
    verifiedDigest?: Digest;
  }[];
  edgeMappings: {
    projectId: ProjectId;
    targetRef: Id;
    planId: Id;
    edgeId: Id;
    externalId: Id;
  }[];
  reconciliationEvidenceRef?: Id;
  /**
   * Per node: unverified until the remote graph matches the reviewed graph; intake admits a node only when verified.
   */
  readinessByNode: {
    nodeId: Id;
    readiness: "unverified" | "verified";
  }[];
}
