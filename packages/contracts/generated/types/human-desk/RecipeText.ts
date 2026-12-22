/**
 * Connector-authored instructions for a human step: goal, why a person is needed, how to remove the manual step in future, environment, exact commands and links, success criteria, known failure modes and what to report back.
 */
export interface RecipeText {
  goal: string;
  whyHuman: string;
  removal: string;
  environment: {
    kind: "host_terminal" | "browser" | "both";
    workingDirectory?: string;
  };
  /**
   * @minItems 1
   * @maxItems 32
   */
  actions: (
    | {
        variant: "command";
        text: string;
      }
    | {
        variant: "visit";
        url: string;
        what: string;
      }
  )[];
  /**
   * @minItems 1
   * @maxItems 16
   */
  success: string[];
  /**
   * @maxItems 16
   */
  failureModes: {
    symptom: string;
    meaning: string;
    next: string;
  }[];
  reportBack: string;
}
