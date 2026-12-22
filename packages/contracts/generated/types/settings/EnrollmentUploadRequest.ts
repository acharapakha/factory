import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Metadata for an enrollment stream targeted to one registered purpose. The nonce reference identifies a server-issued authorization for that slot and session.
 */
export interface EnrollmentUploadRequest {
  projectId: ProjectId;
  enrollmentId: Id;
  purpose: string;
  commandId: CommandId;
  expectedRevision: Id;
  nonceRef: Id;
}
