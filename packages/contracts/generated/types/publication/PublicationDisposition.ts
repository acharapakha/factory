import type { Id } from "../common/Id.ts";

/**
 * The result of publication.readBack.v1: the created graph matches the plan exactly, or it does not, with the conflicting nodes and the evidence the owner reconciles.
 */
export type PublicationDisposition =
  | {
      variant: "verified";
      publicationId: Id;
    }
  | {
      variant: "mismatch";
      publicationId: Id;
      /**
       * @minItems 1
       */
      conflictNodeIds: Id[];
      reconciliationEvidenceRef: Id;
    };
