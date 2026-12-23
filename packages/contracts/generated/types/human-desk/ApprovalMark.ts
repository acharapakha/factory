import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { CriticalMark } from "../ship/CriticalMark.ts";

/**
 * Whether the change behind an approval is critical, from the mark that the approval's own digest covers. `critical` has at least one hit in `mark`. `unknown` means that no such mark is stored, and has none. It is never a second judgment.
 */
export interface ApprovalMark {
  projectId: ProjectId;
  approvalId: Id;
  scopeDigest: Digest;
  state: "critical" | "not_critical" | "unknown";
  mark?: CriticalMark;
}
