import type { Id } from "../common/Id.ts";
import type { EffectProposal } from "../effects/EffectProposal.ts";

/**
 * The proposal for the current validated head and its merge step. Resolve the head, base and any existing pull request from stored evidence. A changed head gets a fresh operation key and approval. Return the original proposal on retry. The plan grants no dispatch authority.
 */
export interface ShipPlan {
  proposal: EffectProposal;
  mergeStepId: Id;
}
