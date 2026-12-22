import type { Destination } from "../common/Destination.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ReceiptState } from "../effects/ReceiptState.ts";

/**
 * One independently observable step of an effect operation, unique under its operation and step ID. Its receipt state follows the effect_step machine. Its targetRef is its destination's (rule step-target-bound in src/rules.ts).
 */
export interface EffectStep {
  stepId: Id;
  dependsOn: Id[];
  targetRef: Id;
  expectedTargetState: Id;
  inputDigest: Digest;
  destination: Destination;
  probeContract: Id;
  actionContract: Id;
  completionContract: Id;
  receiptState: ReceiptState;
  authStateRef?: Id;
  /**
   * Observation references in the order they were recorded.
   */
  observations: Id[];
  completionEvidenceRef?: Id;
}
