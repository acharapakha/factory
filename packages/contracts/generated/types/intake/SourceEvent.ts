import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * One event a connector instance reported; (connectorInstanceId, sourceEventId) is the deduplication key, kept apart from the object key, so one object can receive many revisions and a repeated event admits nothing twice.
 */
export interface SourceEvent {
  connectorInstanceId: Id;
  sourceEventId: Id;
  sourceRevision?: Id;
  observedAt: Instant;
  provenanceRef: Id;
}
