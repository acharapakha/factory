import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";

/**
 * The signal releases.rollbackRequested.v1: roll a release back to its recorded predecessor, at the release revision the requester saw, under its command identity.
 */
export interface RollbackRequested {
  releaseId: Id;
  expectedRevision: number;
  triggerRef: Id;
  commandId: CommandId;
}
