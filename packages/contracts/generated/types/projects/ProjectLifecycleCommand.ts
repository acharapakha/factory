import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Request one lifecycle transition for the project at the revision in the command envelope.
 */
export type ProjectLifecycleCommand =
  | {
      variant: "retry";
      projectId: ProjectId;
      provisioningOperationId: Id;
    }
  | {
      variant: "suspend";
      projectId: ProjectId;
    }
  | {
      variant: "resume";
      projectId: ProjectId;
    }
  | {
      variant: "archive";
      projectId: ProjectId;
      stepUpProof: Id;
    };
