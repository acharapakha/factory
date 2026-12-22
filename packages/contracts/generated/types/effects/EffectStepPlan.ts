import type { Destination } from "../common/Destination.ts";
import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * The planning part of an effect step, as a proposal states it: the step without its receipt state, observations or evidence. Its targetRef is its destination's (rule step-target-bound in src/rules.ts).
 */
export interface EffectStepPlan {
  stepId: Id;
  dependsOn: Id[];
  targetRef: Id;
  expectedTargetState: Id;
  inputDigest: Digest;
  destination: Destination;
  probeContract: Id;
  actionContract: Id;
  completionContract: Id;
}
