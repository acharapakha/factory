import type { Digest } from "../common/Digest.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Recent retro suggestions with their latest work item and measured outcome. Quote all agent text as untrusted.
 */
export interface SuggestionWorkList {
  projectId: ProjectId;
  suggestions: {
    id: string;
    resultDigest: Digest;
    labels: Labels;
    state: "open" | "accepted" | "declined" | "working" | "done" | "failed";
    itemId?: ItemId;
    /**
     * The selected retro number for the weeks around delivery. Null means it was not measured.
     */
    measurement?: {
      before: number | null;
      after: number | null;
    };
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
