import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { HumanStepRecipe } from "../human-desk/HumanStepRecipe.ts";

/**
 * What an agent supplies when requesting a human step: the closed recipe, why the work needs it now, references to what was already prepared, and optional plain-text notes. Has no field for commands, links, checks, targets or assignees.
 */
export interface HumanStepPreparation {
  recipe: HumanStepRecipe;
  reason: string;
  /**
   * @maxItems 32
   */
  prepared: {
    kind: string;
    id: Id;
    revision?: Id;
    digest?: Digest;
  }[];
  notes?: string;
}
