/**
 * A settings layer, lowest first; defaults is written only by release promotion.
 */
export type SettingsLayer = "defaults" | "machine" | "user" | "project" | "work_type" | "role" | "stage" | "session";
