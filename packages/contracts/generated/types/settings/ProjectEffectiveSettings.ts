import type { ProjectId } from "../common/ProjectId.ts";
import type { ProjectSettingOrigin } from "../settings/ProjectSettingOrigin.ts";
import type { SettingsKey } from "../settings/SettingsKey.ts";

/**
 * Settings from the project's recorded setup. An unknown key returns an empty list.
 */
export interface ProjectEffectiveSettings {
  projectId: ProjectId;
  settings: {
    key: SettingsKey;
    value?: unknown;
    origin?: ProjectSettingOrigin;
    memberOrigins?: Readonly<Record<string, ProjectSettingOrigin>>;
    /**
     * Earlier contributions for a selected key, when they can be reconstructed.
     */
    overridden?: {
      member?: string;
      origin: ProjectSettingOrigin;
      value: unknown;
    }[];
  }[];
}
