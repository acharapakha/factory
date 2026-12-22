import type { InputRef } from "../common/InputRef.ts";
import type { HumanStepRecipe } from "../human-desk/HumanStepRecipe.ts";

/**
 * What an agent supplies when requesting a human step: the closed recipe, why the work needs it now, InputRef references to what was already prepared, and optional plain-text notes without control or bidirectional characters. Serialized UTF-8 size is capped at 16 KiB (rule human-step-size). Has no field for commands, links, checks, targets or assignees; secret scanning runs at runtime in feature-human-desk via platform-scan.
 */
export interface HumanStepPreparation {
  recipe: HumanStepRecipe;
  reason: string;
  /**
   * @maxItems 32
   */
  prepared: InputRef[];
  notes?: string;
}
