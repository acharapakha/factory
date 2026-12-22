import type { ObservationDiagnosis } from "../human-desk/ObservationDiagnosis.ts";

/**
 * Rendered self-contained instructions for a human step: connector-authored RecipeText merged with the initial closed diagnosis and the agent's reason and notes, clearly separated from commands and links. Enforces single-line printable ASCII commands, https links, no control or bidirectional characters, and a serialized UTF-8 byte cap (rule human-step-size); connector-approved HTTPS host allowlists and secret scanning run at runtime (see CHARTER.md).
 */
export interface Instructions {
  preamble?: string;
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
  /**
   * @maxItems 32
   */
  missing: ObservationDiagnosis[];
  agentReason: string;
  agentNotes?: string;
}
