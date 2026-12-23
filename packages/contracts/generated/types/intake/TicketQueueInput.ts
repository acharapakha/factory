/**
 * Whether to ask the tracker again. when_old is the default and asks only when it was last asked ten minutes ago or more. now asks in any case, unless a question is already under way.
 */
export interface TicketQueueInput {
  refresh?: "when_old" | "now";
}
