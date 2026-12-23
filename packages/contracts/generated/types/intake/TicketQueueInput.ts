/**
 * Whether to ask the tracker again. when_old is the default and asks only when it was last asked ten minutes ago or more. now asks at once, unless a question is under way or the last one was asked less than a minute ago.
 */
export interface TicketQueueInput {
  refresh?: "when_old" | "now";
}
