import type { SettingsValues } from "./SettingsValues.ts";

/**
 * A change to the session layer: only keys whose max_layer is session or above (and min_layer, if set, at or below); null unsets a key.
 */
export interface SettingsPatchForSession {
  "poc.time_box"?: SettingsValues["poc.time_box"] | null;
  "project.bindings.{role}"?: { [key: string]: SettingsValues["project.bindings.{role}"][string] | null };
  "policy.hard_deny"?: SettingsValues["policy.hard_deny"] | null;
}
