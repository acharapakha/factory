/**
 * How an opened conversation began. Started is a fresh start, resumed codes continue an existing conversation, and other codes give the reason for replacement. Null means no decision was recorded.
 */
export type RunConversation =
  | null
  | "started"
  | "live_resumed"
  | "resumed"
  | "round_resumed"
  | "quota"
  | "too_long"
  | "refused"
  | "work_unread"
  | "objective_changed"
  | "permissions_changed"
  | "account_changed"
  | "tools_changed"
  | "program_changed"
  | "setup_changed"
  | "binding_changed"
  | "workspace_missing"
  | "unsupported"
  | "missing"
  | "stalled";
