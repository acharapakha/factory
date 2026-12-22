import type { AssignmentId } from "../common/AssignmentId.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * The signal session.mailboxReady.v1: identifiers of the mailbox that has work, never content or authority.
 */
export interface MailboxWakeup {
  projectId: ProjectId;
  recipientAssignmentId: AssignmentId;
  eventId?: Id;
}
