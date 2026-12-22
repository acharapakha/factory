// The settings layers and the schema IDs the settings generator writes. Kept apart from settings.ts so
// the profile and the generator can know these IDs without importing the catalogue checks. Dev-only.

import { existsSync } from "node:fs";
import { join } from "node:path";

/** Where the catalogue lives, relative to the package root. */
export const KEYS_FILE = "settings/keys.yaml";

/** All layers, lowest first; `defaults` is layer 1 and is written only by release promotion. */
export const LAYERS = ["defaults", "machine", "user", "project", "work_type", "role", "stage", "session"] as const;
export type Layer = (typeof LAYERS)[number];
export const WRITABLE = LAYERS.slice(1);

export const urn = (name: string): string => `urn:factory:settings:${name}:1`;

export function patchName(layer: Layer): string {
  return `SettingsPatchFor${layer
    .split("_")
    .map((w) => `${w.charAt(0).toUpperCase()}${w.slice(1)}`)
    .join("")}`;
}

export const HTTP_WRITES = [
  ["user", "UpdateUserSettings"],
  ["machine", "UpdateMachineSettings"],
  ["project", "UpdateProjectSettings"],
] as const;

/** The names the generator gives the settings schemas it writes; known to the profile while keys.yaml exists. */
const GENERATED = [
  "SettingsLayer",
  "SettingsApplyPoint",
  "SettingsKey",
  "SettingsExplainRequest",
  "InstanceSettingsExplainRequest",
  "EffectiveSettings",
  ...HTTP_WRITES.map(([, name]) => name),
  "SettingsValues",
  "SettingsPatch",
  ...WRITABLE.map(patchName),
  "SettingsKeyProvenance",
  "SettingsProvenance",
  "PolicyWidenDelta",
  "SettingsWriteCommand",
] as const;

/** The schema IDs the generator writes for a package root, empty when it has no catalogue. */
export function settingsIds(root: string): ReadonlySet<string> {
  return new Set(existsSync(join(root, KEYS_FILE)) ? GENERATED.map(urn) : []);
}
