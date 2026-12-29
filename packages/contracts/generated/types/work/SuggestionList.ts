import type { Digest } from "../common/Digest.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Recent retro suggestions in newest report order. Quote all agent text as untrusted.
 */
export interface SuggestionList {
  projectId: ProjectId;
  suggestions: {
    id: string;
    resultDigest: Digest;
    labels: Labels;
    state: "open" | "accepted" | "declined" | "done";
    suggestion: {
      title: string;
      /**
       * @minItems 1
       */
      happened: string[];
      cost: string;
      change: string;
      expect: string;
      number:
        | "failed_tries"
        | "returns"
        | "joins"
        | "time_to_end"
        | "waiting_for_owner"
        | "checks"
        | "tokens"
        | "added_lines";
      kind: "change" | "setting" | "factory";
      own?: {
        kind: "instruction" | "skill" | "work-type";
        name: string;
        text: string;
      };
    };
  }[];
}
