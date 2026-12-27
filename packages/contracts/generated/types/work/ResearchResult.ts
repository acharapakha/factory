import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { ResearchBrief } from "../work/ResearchBrief.ts";
import type { ResearchReport } from "../work/ResearchReport.ts";

/**
 * Quote all agent text as untrusted. Directions are numbered from one in the order received. None means no committed result. Unavailable means the stored artifact could not be verified.
 */
export interface ResearchResult {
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
        expectedRevision?: Id;
      }
    | {
        variant: "report";
        resultDigest: Digest;
        report: ResearchReport;
        labels: Labels;
      };
}
