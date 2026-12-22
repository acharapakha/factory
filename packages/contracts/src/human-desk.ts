// Human-step guide interface and recipe overlap metadata, typed only with generated contracts shapes.

import type { Duration } from "../generated/types/common/Duration.ts";
import type { BindingFacts } from "../generated/types/human-desk/BindingFacts.ts";
import type { HumanStepRecipe } from "../generated/types/human-desk/HumanStepRecipe.ts";
import type { RecipeText } from "../generated/types/human-desk/RecipeText.ts";
import type { StepObservation } from "../generated/types/human-desk/StepObservation.ts";

/** Name of every closed human-step recipe variant. */
export type HumanStepRecipeName = HumanStepRecipe["variant"];

/**
 * Overlap metadata per recipe: `performs` names the effect class an agent could use to perform the same
 * action, or `"none"` when no agent tool can perform it.
 */
export interface HumanStepRecipeMeta {
  readonly performs: "none" | string;
}

/**
 * Exhaustive metadata table for every human-step recipe. TypeScript rejects any recipe variant added to
 * `HumanStepRecipe` without a `performs` entry here.
 */
export const HUMAN_STEP_RECIPES = {
  connector_setup: { performs: "none" },
  credential_rotate: { performs: "none" },
} as const satisfies Readonly<Record<HumanStepRecipeName, HumanStepRecipeMeta>>;

/**
 * Connector-owned guide for human-only steps: produces deterministic instructions and deterministic
 * external-system observations, and declares the connector's re-check schedule.
 */
export interface SetupGuide {
  describe(recipe: HumanStepRecipe, binding: BindingFacts): RecipeText;
  observe(recipe: HumanStepRecipe, binding: BindingFacts): Promise<StepObservation>;
  readonly recheckAfter: readonly [Duration, ...Duration[]];
}
