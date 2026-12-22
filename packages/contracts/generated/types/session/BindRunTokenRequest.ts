import type { Digest } from "../common/Digest.ts";
import type { Fence } from "../common/Fence.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Bind the host token hash once per fence. Control must match the authenticated provisioning result, stored assembly digest and live fence under lock. Return the bound fence on replay. A different hash or assembly conflicts.
 */
export interface BindRunTokenRequest {
  projectId: ProjectId;
  fence: Fence;
  assemblyDigest: Digest;
  tokenHash: Digest;
}
