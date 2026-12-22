import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Poll only the provider account authorized for this project and binding on the designated quota host. Verify the binding under workflow control. No slot or active attempt is required. Polling grants no access to run content.
 */
export interface QuotaPollRequest {
  projectId: ProjectId;
  provider: string;
  providerAccountRef: Id;
}
