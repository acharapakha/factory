import type { HumanStepRefusal } from "../human-desk/HumanStepRefusal.ts";
import type { HumanStepRef } from "../tools/HumanStepRef.ts";

/**
 * Result of the request_human_step MCP tool: either an opened or joined human step reference, or a typed refusal (unsupported_step, invalid_parameters, secret_detected or declined_by_owner).
 */
export type RequestHumanStepResult =
  | {
      variant: "opened";
      step: HumanStepRef;
    }
  | {
      variant: "refused";
      refusal: HumanStepRefusal;
    };
