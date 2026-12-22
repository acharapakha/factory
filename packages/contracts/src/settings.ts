// Runtime helpers over the generated settings metadata.

import type { SettingsApplyPoint, SettingsKey, SettingsValues } from "../generated/index.ts";
import { type SettingsKeyMeta, settingsKeyMeta } from "../generated/settings/keys.ts";

/**
 * When a change to an unordered key takes effect, given the values its conditions read; undefined for
 * an ordered key, whose tightening and loosening apply at their own points.
 */
export function settingsApplyPoint(key: SettingsKey, values: Partial<SettingsValues>): SettingsApplyPoint | undefined {
  const apply: SettingsKeyMeta["apply"] = settingsKeyMeta[key].apply;
  if (!("at" in apply)) return undefined;
  for (const c of apply.when ?? []) {
    if (values[c.key] === c.equals) return c.at;
  }
  return apply.at;
}
