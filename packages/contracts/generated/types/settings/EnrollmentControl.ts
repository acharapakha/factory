import type { Id } from "../common/Id.ts";

/**
 * Request verification, cancellation, or disablement of the enrollment named in the route at the expected revision. The server resolves its generation.
 */
export interface EnrollmentControl {
  variant: "verify" | "cancel" | "disable";
  connectorInstanceId: Id;
}
