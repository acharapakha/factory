import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Labels } from "../common/Labels.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * An inert attachment for one evidence member. Bytes are base64 encoded for JSON. Verify the byte count and digest against the pinned member before display.
 */
export interface DeskEvidence {
  projectId: ProjectId;
  entryId: Id;
  memberId: Id;
  mediaType: string;
  byteCount: number;
  digest: Digest;
  bytes: string;
  labels: Labels;
  provenanceRef: Id;
  disclosureScopeRef: Id;
}
