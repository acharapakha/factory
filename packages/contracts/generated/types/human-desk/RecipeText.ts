/**
 * Connector-authored instructions for a human step: goal, why a person is needed, how to remove the manual step in future, environment, single-line printable ASCII commands, https links, success criteria, known failure modes and what to report back. Prose fields forbid control and bidirectional characters; connector-approved HTTPS host allowlists and secret scanning run at runtime (see CHARTER.md).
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
