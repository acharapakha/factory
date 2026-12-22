import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Fence } from "../common/Fence.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { DeliveryState } from "../messaging/DeliveryState.ts";
import type { RedirectDisposition } from "../messaging/RedirectDisposition.ts";

/**
 * One recipient's delivery of a message. A presented or acknowledged delivery is bound to a batch under a fence of its resolved run; an acknowledged one has the fenced checkpoint's acknowledgement, and only it does; a redirected, held or bounced one records the matching redirect disposition (rule delivery-state in src/rules.ts). possibly_seen survives re-presentation.
 */
export interface Delivery {
  projectId: ProjectId;
  deliveryId: Id;
  messageId: Id;
  recipientAssignmentId: AssignmentId;
  resolvedRunId?: RunId;
  /**
   * The runs the delivery followed through recorded successor links, oldest first.
   */
  successorChain: RunId[];
  state: DeliveryState;
  batchId?: Id;
  possibly_seen: boolean;
  presentedFence?: Fence;
  acknowledgementRef?: Id;
  redirectDisposition?: RedirectDisposition;
  resolutionRef?: Id;
}
