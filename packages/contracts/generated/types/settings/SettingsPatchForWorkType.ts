import type { SettingsValues } from "./SettingsValues.ts";

/**
 * A change to the work_type layer: only keys whose max_layer is work_type or above (and min_layer, if set, at or below); null unsets a key.
 */
export interface SettingsPatchForWorkType {
  "leases.max_wait_hold"?: SettingsValues["leases.max_wait_hold"] | null;
  "poc.time_box"?: SettingsValues["poc.time_box"] | null;
  "channel.ask_deadline"?: SettingsValues["channel.ask_deadline"] | null;
  "session.skills"?: SettingsValues["session.skills"] | null;
  "session.tools"?: SettingsValues["session.tools"] | null;
  "check_in.triggers"?: SettingsValues["check_in.triggers"] | null;
  "project.bindings.{role}"?: { [key: string]: SettingsValues["project.bindings.{role}"][string] | null };
  "policy.hard_deny"?: SettingsValues["policy.hard_deny"];
}
