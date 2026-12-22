import type { Id } from "../common/Id.ts";
import type { RequestIdentity } from "../common/RequestIdentity.ts";

/**
 * The result of messaging.scanMailbox.v1: the pending deliveries found, the wakeups reissued, and the staged requests of abandoned turns marked abandoned.
 */
export interface MailboxScanDisposition {
  pendingDeliveryIds: Id[];
  wakeupsReissued: number;
  abandonedStagedRequests: RequestIdentity[];
}
