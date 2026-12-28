import type { EffectProposal } from "../effects/EffectProposal.ts";

/**
 * A proposal to push the change and prove that its pull request is open and matches the change.
 */
export interface PublicationPlan {
  proposal: EffectProposal;
}
