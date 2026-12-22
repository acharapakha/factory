import type { AssignmentId } from "../common/AssignmentId.ts";
import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * Input to humanDesk.requestStep.v1: open or join a human step from a work item workflow, either via a missing-credential route (with a closed reason code) or a reference to an agent preparation stored over the API path. Carries no free text so secrets cannot enter workflow history. When scope.assignmentId is present, it must equal assignmentId (rule assignment-consistent).
 */
export interface HumanStepRequest {
  scope: Scope;
  assignmentId: AssignmentId;
  commandId: CommandId;
  origin:
    | {
        variant: "missing_credential";
        bindingRef: Id;
        effectClass: string;
        reason:
          | "missing_binding"
          | "binding_unverified"
          | "binding_failing"
          | "credential_expired"
          | "credential_revoked";
      }
    | {
        variant: "agent_request";
        preparationRef: string;
      };
}
