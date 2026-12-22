import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * Payload of pipeline.leaseDenied.v1: notifies WorkItemWorkflow that a queued lease request was denied on resource retirement, policy revocation or wait-cycle rejection.
 */
export interface LeaseDeniedSignal {
  requestId: Id;
  assignmentId: AssignmentId;
  runId: RunId;
  reasonCode: string;
  itemId?: ItemId;
  denialEvidenceId?: Id;
}
