import type { Id } from "../common/Id.ts";

/**
 * Close an audited attach grant or viewer.
 */
export interface AttachClosePayload {
  auditId: Id;
}
