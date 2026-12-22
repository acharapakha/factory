import type { TemplateSettingsKey } from "../../settings/keys.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { RunId } from "../common/RunId.ts";
import type { SettingsKey } from "./SettingsKey.ts";
/**
 * Select one effective setting and optionally one member of a template key.
 */
export type SettingsExplainRequest = { itemId?: ItemId; runId?: RunId; machineId?: Id } & (
  | { key: SettingsKey; member?: never }
  | { key: TemplateSettingsKey; member: string }
);
