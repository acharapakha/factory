import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * A wake-up on the internal bus, published on the subject wake.<topic>. It announces a committed fact (by eventId) or available work, and carries identifiers only, never the fact: the recipient reads authoritative state. topic is <aggregate kind>.<event>.
 */
export interface WakeMessage {
  eventId?: Id;
  topic: string;
  projectId: ProjectId;
}
