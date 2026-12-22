import type { Id } from "../common/Id.ts";

/**
 * Request one lifecycle transition for the project at the revision in the command envelope.
 */
export type ProjectLifecycleCommand =
  | {
      variant: "retry";
      provisioningOperationId: Id;
    }
  | {
      variant: "suspend";
    }
  | {
      variant: "resume";
    }
  | {
      variant: "archive";
      stepUpProof: Id;
    };
