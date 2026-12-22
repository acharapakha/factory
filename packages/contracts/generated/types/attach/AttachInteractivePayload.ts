import type { Id } from "../common/Id.ts";

/**
 * Request interactive control of an audited read-only attach. Applying the command requires verified action approval resolved from authenticated context.
 */
export interface AttachInteractivePayload {
  auditId: Id;
}
