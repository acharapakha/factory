import type { AttachGrantToken } from "../attach/AttachGrantToken.ts";
import type { AttachRunPhase } from "../attach/AttachRunPhase.ts";
import type { AttachTarget } from "../attach/AttachTarget.ts";
import type { AttemptId } from "../common/AttemptId.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * An audited read-only attach grant for one run attempt. The response is private and served with Cache-Control no-store. Its display command is the canonical rendering of the grant and target.
 */
export interface AttachViewResponse {
  auditId: Id;
  runId: RunId;
  attemptId: AttemptId;
  grantToken: AttachGrantToken;
  expiresAt: Instant;
  runPhase: AttachRunPhase;
  interactiveAllowed: boolean;
  displayCommand: string;
  target: AttachTarget;
}
