import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Check one migration trigger at a closed traversal boundary. The project, item, boundaryTraversalId and checkKey identify the check. Retries reuse the original (projectId, workflowId, effectSeq) with the unprefixed wi/<itemId>. A command or trigger requests a check and grants no authority.
 */
export interface MigrationRequest {
  projectId: ProjectId;
  itemId: ItemId;
  itemManifestRef: Id;
  workflowId: string;
  effectSeq: number;
  boundaryTraversalId: Id;
  checkKey:
    | {
        variant: "command";
        commandKey: string;
      }
    | {
        variant: "trigger";
        triggerRef: Id;
      }
    | {
        variant: "manifest_revoked";
        triggerRef: Id;
        revokedDigest: Digest;
      };
  target:
    | {
        variant: "unplanned";
      }
    | {
        variant: "planned";
        targetManifestRef: Id;
        planRef: Id;
      };
}
