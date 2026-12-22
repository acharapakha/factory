import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { EffectStep } from "../effects/EffectStep.ts";
import type { OperationState } from "../effects/OperationState.ts";
import type { PartialDisposition } from "../effects/PartialDisposition.ts";

/**
 * A business intent with external effects, identified by operationKey independently of its input digest. partialDisposition is present exactly in needs_owner, compensating, compensated, superseded_by_route and abandoned, and then partitions the step IDs (rule partial-disposition in src/rules.ts). No two steps share a step ID (rule steps-distinct).
 */
export interface EffectOperation {
  operationId: Id;
  projectId: ProjectId;
  itemId?: ItemId;
  operationKey: Id;
  effectClass: string;
  inputDigest: Digest;
  proposalRef: Id;
  authorityRef?: Id;
  onPartial: "complete_forward" | "compensate";
  operationState: OperationState;
  partialDisposition?: PartialDisposition;
  /**
   * The steps in dependency order; a single effect has one.
   *
   * @minItems 1
   */
  steps: EffectStep[];
}
