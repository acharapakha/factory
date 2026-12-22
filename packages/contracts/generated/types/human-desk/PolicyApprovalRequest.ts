import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { ApprovalScope } from "../security/ApprovalScope.ts";

/**
 * The input of approval.request.v1, after a policy decision: open an approval with a scope fixed when it opens, or attach a step to an existing approval. The authority context is never supplied by the caller.
 */
export type PolicyApprovalRequest =
  | {
      variant: "open";
      scope: Scope;
      authorizationRef: Id;
      proposalRef: Id;
      approvalScope: ApprovalScope;
    }
  | {
      variant: "attach";
      scope: Scope;
      authorizationRef: Id;
      approvalId: Id;
      operationKey: Id;
      stepId: Id;
    };
