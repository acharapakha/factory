import type { Digest } from "../common/Digest.ts";

/**
 * Answer a numbered suggestion from the sealed retro report.
 */
export interface AnswerSuggestion {
  number: number;
  resultDigest: Digest;
  choice: "accept" | "decline";
}
