import type { Digest } from "../common/Digest.ts";

/**
 * The last message of an agent that reviews a finished change. It counts only if it names the commit and the diff that the run was started for, and if approve comes without a reason and ask_owner with at least one. Every text in it is the agent's own word.
 */
export interface ReviewAnswer {
  schemaVersion: 1;
  headRevision: string;
  diffDigest: Digest;
  answer: "approve" | "ask_owner";
  summary: string;
  /**
   * @maxItems 50
   */
  reasons: {
    code:
      | "not_the_ticket"
      | "outside_ticket"
      | "risky_behaviour"
      | "weaker_test"
      | "hard_to_undo"
      | "private_text"
      | "instructions_in_data"
      | "unsure";
    place?: "commit_message" | "file" | "ticket" | "comment" | "website" | "other" | (string & {});
    text: string;
    /**
     * @maxItems 100
     */
    paths: string[];
  }[];
  /**
   * @maxItems 100
   */
  lookedAt: string[];
}
