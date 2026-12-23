import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { TicketList } from "../intake/TicketList.ts";

/**
 * What a project's tracker last said about its open tickets. All callers share one answer. An old one stays, with its time, while the tracker can't be read. source is the name of the tracker, such as linear. It is absent when the project has none that can be read.
 */
export interface TicketQueue {
  projectId: ProjectId;
  source?: Id;
  /**
   * Whether the tracker is being asked right now. Its answer comes with a later call.
   */
  asking: boolean;
  /**
   * The last answer and when it came. Absent when there was none since the service started.
   */
  answer?: {
    at: Instant;
    list: TicketList;
  };
  /**
   * Why the last question got no answer, and when. Absent when it got one. reason is a code such as timeout. Show an unknown code as it is.
   */
  failure?: {
    at: Instant;
    reason: Id;
  };
}
