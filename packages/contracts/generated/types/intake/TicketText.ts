import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The text intake would use now. To start only this version send revision as expectedRevision on SubmitIntake. The digest covers the connector, ticket ID and key, raw title, description and ordered comment IDs and texts. Changes to tracker timestamps and planning fields leave it alone.
 */
export interface TicketText {
  projectId: ProjectId;
  key: Id;
  answer:
    | {
        variant: "ticket";
        title: string;
        description: string;
        comments: string[];
        labels: Labels;
        revision: Digest;
      }
    | {
        variant: "refusal";
        reason: Id;
      };
}
