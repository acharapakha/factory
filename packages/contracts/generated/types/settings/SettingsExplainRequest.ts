import type { TemplateSettingsKey } from "../../settings/keys.ts";
import type { Scope } from "../common/Scope.ts";
import type { SettingsKey } from "./SettingsKey.ts";
/**
 * Select one effective setting and optionally one member of a template key.
 */
export type SettingsExplainRequest = { scope: Scope; machineId?: string } & (
  | { key: SettingsKey; member?: never }
  | { key: TemplateSettingsKey; member: string }
);
