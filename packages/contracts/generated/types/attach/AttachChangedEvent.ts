import type { AttachRunPhase } from "../attach/AttachRunPhase.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { RunId } from "../common/RunId.ts";

/**
 * The current attach mode and run state after an attach transition.
 */
export interface AttachChangedEvent {
  runId: RunId;
  auditId: Id;
  mode: "detached" | "read_only" | "interactive";
  runState: AttachRunPhase;
  pendingBoundary: boolean;
  occurredAt: Instant;
}
