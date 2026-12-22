import type { CommandId } from "../common/CommandId.ts";
import type { Destination } from "../common/Destination.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Scope } from "../common/Scope.ts";

/**
 * The input of effect.propose.v1: a logical effect operation to record under its command ID and operation key, with its step plan. A different input digest under the same key is an idempotency conflict. Each planned step is the planning part of an effect step, without receipt state or observations.
 */
export interface EffectProposal {
  commandId: CommandId;
  scope: Scope;
  operationKey: Id;
  effectClass: string;
  inputDigest: Digest;
  onPartial: "complete_forward" | "compensate";
  /**
   * @minItems 1
   */
  steps: {
    stepId: Id;
    dependsOn: Id[];
    targetRef: Id;
    expectedTargetState: Id;
    inputDigest: Digest;
    destination: Destination;
    probeContract: Id;
    actionContract: Id;
    completionContract: Id;
  }[];
}
