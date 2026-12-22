import type { Id } from "../common/Id.ts";

/**
 * Closed union of human-step recipes and their typed parameters. Reviewed connector code supplies every command, link and verification check for each recipe; callers supply only these parameters.
 */
export type HumanStepRecipe =
  | {
      variant: "connector_setup";
      bindingRef: Id;
    }
  | {
      variant: "credential_rotate";
      bindingRef: Id;
      detectionId: Id;
    };
