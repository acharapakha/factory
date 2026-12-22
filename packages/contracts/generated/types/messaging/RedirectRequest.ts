import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Reconcile a pending delivery of the dead run. Messaging verifies the addressee and reads the redirect policy, successor link and eligibility before redirecting, holding or bouncing it.
 */
export interface RedirectRequest {
  projectId: ProjectId;
  deliveryId: Id;
  deadRunId: RunId;
}
