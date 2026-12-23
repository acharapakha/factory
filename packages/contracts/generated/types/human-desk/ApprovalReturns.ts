import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Whether an approval's change can go back to the agent, and how often that already happened to its ticket. `possible` is the only state in which it can. `used_up` means that `used` reached `limit`, and `unsupported` that the work began with a kind of work or a build that knows no way back. `sent_back` and `closed` mean that this request was answered.
 */
export interface ApprovalReturns {
  projectId: ProjectId;
  approvalId: Id;
  scopeDigest: Digest;
  state: "possible" | "used_up" | "unsupported" | "sent_back" | "closed";
  used: number;
  limit: number;
}
