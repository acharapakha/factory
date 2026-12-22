import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";
import type { StreamCursor } from "../events/StreamCursor.ts";

/**
 * The start of a fresh subscription or the recovery after a gap: one authorized read of the projection (by reference, so it keeps its labels) and the high-water cursor to resume from, in the negotiated event major.
 */
export interface StreamSnapshot {
  projectId: ProjectId;
  eventMajor: number;
  cursor: StreamCursor;
  takenAt: Instant;
  projection: Ref;
}
