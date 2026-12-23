import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";

/**
 * One answer of a project's tracker about its open tickets. complete says whether tickets holds all of them. Neither the order nor ready says which ticket is started next: a person starts each one.
 */
export interface TicketList {
  /**
   * Ordered by priority, those without one last, and then by age with the oldest first.
   *
   * @maxItems 500
   */
  tickets: {
    key: Id;
    /**
     * Untrusted text from the tracker. A longer title ends with an ellipsis.
     */
    title: string;
    url: string;
    /**
     * unstarted is marked as to do, and started is being worked on by anyone.
     */
    state: "unstarted" | "started";
    priority: "urgent" | "high" | "medium" | "low" | "none";
    createdAt: Instant;
    /**
     * Whether every ticket in dependsOn is closed. A cancelled or unknown one is not.
     */
    ready: boolean;
    /**
     * The tickets that must be closed first. cancelled means that the work never happened, so a person has to decide whether it is still needed.
     *
     * @maxItems 100
     */
    dependsOn: {
      key: Id;
      state: "open" | "closed" | "cancelled" | "unknown";
    }[];
  }[];
  complete: boolean;
  /**
   * Open tickets that nobody has marked as to do. There can be more than count unless complete is true.
   */
  backlog: {
    count: number;
    complete: boolean;
  };
}
