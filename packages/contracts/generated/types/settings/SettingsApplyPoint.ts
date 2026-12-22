/**
 * When a changed settings value takes effect.
 */
export type SettingsApplyPoint =
  | "immediate"
  | "next_tool_call"
  | "next_egress"
  | "next_dispatch"
  | "next_turn"
  | "next_session"
  | "next_stage"
  | "new_items";
