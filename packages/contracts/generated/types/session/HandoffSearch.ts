/**
 * Which handoffs to read. Without a field, all of the project. itemId covers every start of that item's ticket. Each of the words has to stand in what the agent said, in upper or lower case. Page size defaults to 25.
 */
export interface HandoffSearch {
  itemId?: string;
  words?: string;
  author?: "agent" | "factory";
  role?: "writer" | "helper" | "reviewer" | "researcher" | "question" | "unknown";
  typeOfWork?:
    | "implementation"
    | "repair"
    | "review"
    | "research"
    | "plan"
    | "decision"
    | "triage"
    | "reproduction"
    | "retrospective"
    | "question"
    | "other";
  result?: "done" | "partly_done" | "blocked" | "nothing_to_do" | "failed" | "cancelled" | "interrupted";
  smooth?: "yes" | "with_detours" | "no" | "unknown";
  limit?: number;
  cursor?: string;
}
