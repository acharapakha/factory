import type { Digest } from "../common/Digest.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ResearchBrief } from "../work/ResearchBrief.ts";

/**
 * Quote all agent text as untrusted. Directions are numbered from one in the order received. None means no committed result. Unavailable means the stored artifact could not be verified.
 */
export interface WorkResult {
  projectId: ProjectId;
  itemId: ItemId;
  result:
    | {
        variant: "none";
      }
    | {
        variant: "unavailable";
      }
    | {
        variant: "brief";
        resultDigest: Digest;
        brief: ResearchBrief;
        labels: Labels;
      };
}
