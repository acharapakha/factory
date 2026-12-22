import type { Id } from "../common/Id.ts";

/**
 * The result of gate.assess.v1: the gate passed, failed with a reason code, or needs the owner (an advisory-only assessment of tainted input, an abstention, a single voter or a disagreement).
 */
export type GateVerdict =
  | {
      variant: "passed";
      findingRefs: Id[];
      ballotSetRef?: Id;
    }
  | {
      variant: "failed";
      reasonCode: string;
      findingRefs: Id[];
      ballotSetRef?: Id;
    }
  | {
      variant: "owner_required";
      reason: "tainted_advisory" | "abstention" | "single_voter" | "disagreement";
      approvalScopeRef: Id;
      ballotSetRef?: Id;
    };
