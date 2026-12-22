import type { Id } from "../common/Id.ts";

/**
 * The input of publication.readBack.v1: the publication to read back, and the reviewed revision it must match.
 */
export interface PublicationRef {
  publicationId: Id;
  reviewedRevision: Id;
}
