import type { AssignmentId } from "../common/AssignmentId.ts";
import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";
import type { HumanStepPreparation } from "../human-desk/HumanStepPreparation.ts";

/**
 * Input to humanDesk.requestStep.v1: open or join a human step from a work item workflow, either via a missing-credential route or an agent preparation. When scope.assignmentId is present, it must equal assignmentId (rule assignment-consistent).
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
        reason: string;
      }
    | {
        variant: "agent_request";
        preparation: HumanStepPreparation;
      };
}
