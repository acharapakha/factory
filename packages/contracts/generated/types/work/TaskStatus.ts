/**
 * State of the task machine, or unknown when the reader has no reliable state.
 */
export type TaskStatus =
  | "pending"
  | "ready"
  | "running"
  | "waiting_capacity"
  | "waiting_lease"
  | "waiting_answer"
  | "waiting_approval"
  | "waiting_human_step"
  | "waiting_linked_item"
  | "waiting_quota"
  | "waiting_credential"
  | "done"
  | "failed"
  | "cancelled"
  | "unknown"
  | (string & {});
