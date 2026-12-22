import type { CommandId } from "../common/CommandId.ts";

/**
 * Request body for POST /v1/projects/{projectId}/human-steps/{id}/cancel: the owner's reason for declining a human step and a scoped commandId.
 */
export interface HumanStepCancelRequest {
  commandId: CommandId;
  reason: string;
}
