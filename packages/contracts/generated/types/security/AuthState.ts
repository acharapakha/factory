import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The current authorization of one effect step (writer broker). Under an approval it names the approval and its step scope together: invocationState is the state of the invocation record keyed by (approvalId, stepScopeDigest), never by the approval-wide scopeDigest (rule step-invocation-key in src/rules.ts).
 */
export interface AuthState {
  operationKey: Id;
  stepId: Id;
  approvalId?: Id;
  scopeDigest?: Digest;
  stepScopeDigest?: Digest;
  policyRevision: Id;
  /**
   * The state of the authorization machine.
   */
  state:
    | "received"
    | "rejected"
    | "identified"
    | "evaluated"
    | "det_checking"
    | "allowed"
    | "approval_pending"
    | "rechecking"
    | "authorized"
    | "denied"
    | "consumed";
  invocationState?: "reserved" | "consumed" | "released";
  finalCheckRef?: Id;
}
