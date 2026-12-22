import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Resolve a runtime against the item's manifest. Retries reuse (projectId, workflowId, effectSeq) from the original workflow effect. The workflow ID is local to the project, without a namespace prefix. Stage entry, revocation and promotion after a park select for the traversal. Only a fresh session selects for one assignment and session. Native resume keeps its assembly.
 */
export interface ResolutionScope {
  projectId: ProjectId;
  itemId: ItemId;
  itemManifestRef: Id;
  workflowId: string;
  effectSeq: number;
  traversalId: Id;
  trigger:
    | {
        variant: "stage_entered";
      }
    | {
        variant: "runtime_revoked";
        revocationId: Id;
        revokedDigest: Digest;
      }
    | {
        variant: "new_eligible_set_promoted";
        promotionId: Id;
      }
    | {
        variant: "provision_session";
        assignmentId: AssignmentId;
        sessionId: Id;
      };
}
