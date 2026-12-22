import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Poll the selected provider account after verifying it against the project and attempt binding.
 */
export interface QuotaPollRequest {
  projectId: ProjectId;
  fence: Fence;
  provider: string;
  providerAccountRef: Id;
}
