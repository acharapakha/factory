import type { TemplateSettingsKey } from "../../settings/keys.ts";
import type { SettingsApplyPoint } from "./SettingsApplyPoint.ts";
import type { SettingsKey } from "./SettingsKey.ts";
import type { SettingsKeyProvenance } from "./SettingsKeyProvenance.ts";
import type { SettingsValues } from "./SettingsValues.ts";
/**
 * One effective setting, its contributing layers, and readiness to use it.
 */
export type EffectiveSettings = {
  provenance: SettingsKeyProvenance;
  contributors: SettingsKeyProvenance[];
  revision: number;
  policyVersion: number;
  pendingApplyPoint?: SettingsApplyPoint;
  conflicts: "invalid_override"[];
  readiness: {
    status: "ready" | "blocked" | "degraded";
    codes: (
      | "missing_binding"
      | "unverified_binding"
      | "invalid_override"
      | "missing_profile"
      | "auto_ship_unavailable"
      | "expired_widen"
    )[];
  };
} & (
  | { [K in SettingsKey]: { key: K; member?: never; value: SettingsValues[K] } }[SettingsKey]
  | {
      [K in TemplateSettingsKey]: { key: K; member: string; value: SettingsValues[K][keyof SettingsValues[K]] };
    }[TemplateSettingsKey]
);
