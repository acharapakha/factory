import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SourceEvent } from "../intake/SourceEvent.ts";

/**
 * The signal pipeline.intakeReceived.v1 sends to an item's workflow once the binding transaction commits: the bound intake, its binding and the source event that deduplicates it. It carries references, never content.
 */
export interface BoundIntakeSignal {
  projectId: ProjectId;
  intakeId: Id;
  bindingRef: Id;
  sourceEvent: SourceEvent;
}
