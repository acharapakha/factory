import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { LineageGrant } from "../work/LineageGrant.ts";

/**
 * An owner-reviewed plan revision: its nodes and relationships, bound by digest. Node and edge IDs are logical and stable across revisions; each edge joins two distinct nodes of the plan and the graph is acyclic (rule plan-graph in src/rules-work.ts). A lineage grant is bound to this revision and names only its nodes (rule lineage-grant-bound).
 */
export interface ReviewedPlan {
  planId: Id;
  revision: Id;
  digest: Digest;
  ownerReviewRef: Id;
  targetRef: Id;
  milestones: Id[];
  /**
   * @minItems 1
   */
  nodes: {
    nodeId: Id;
    acceptanceCriteriaRef: Id;
    requirementRefs: Id[];
    adrRefs: Id[];
    knowledgeRefs: Id[];
    size: string;
    resourceRefs: Id[];
    payloadDigest: Digest;
  }[];
  edges: {
    edgeId: Id;
    fromNodeId: Id;
    toNodeId: Id;
    kind: string;
  }[];
  lineageGrant?: LineageGrant;
}
