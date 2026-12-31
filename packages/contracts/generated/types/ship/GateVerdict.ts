import type { Id } from "../common/Id.ts";
import type { ApprovalScope } from "../security/ApprovalScope.ts";
import type { GateOwnerReason } from "../ship/GateOwnerReason.ts";
import type { GateReasonCode } from "../ship/GateReasonCode.ts";

/**
 * The result of gate.assess.v1: the gate passed, failed with a reason code, or requires an owner decision with every reason that fired and the complete approval scope (rule gate-approval-bound in src/rules-ship.ts).
 */
export type GateVerdict =
  | {
      variant: "passed";
      assessmentRef: Id;
      ballotSetRef?: Id;
    }
  | {
      variant: "failed";
      assessmentRef: Id;
      reasonCode: GateReasonCode;
    }
  | {
      variant: "owner_required";
      assessmentRef: Id;
      /**
       * @minItems 1
       */
      reasons: GateOwnerReason[];
      /**
       * The review was of the commit before a join, and it raised no objection.
       */
      reviewAfterJoin?: boolean;
      approvalScope: ApprovalScope;
      /**
       * The objection to this version can be checked again before merge approval.
       */
      secondLook?: boolean;
      /**
       * The owner asked to see this version. An objection must not end the round before they did.
       */
      ownerLook?: boolean;
    };
