import type { ErrorObject } from "ajv";
import type { SettingsPatch } from "../types/settings/SettingsPatch.ts";
import type { SettingsPatchForMachine } from "../types/settings/SettingsPatchForMachine.ts";
import type { SettingsPatchForProject } from "../types/settings/SettingsPatchForProject.ts";
import type { SettingsPatchForRole } from "../types/settings/SettingsPatchForRole.ts";
import type { SettingsPatchForSession } from "../types/settings/SettingsPatchForSession.ts";
import type { SettingsPatchForStage } from "../types/settings/SettingsPatchForStage.ts";
import type { SettingsPatchForUser } from "../types/settings/SettingsPatchForUser.ts";
import type { SettingsPatchForWorkType } from "../types/settings/SettingsPatchForWorkType.ts";
import type { SettingsWriteCommand } from "../types/settings/SettingsWriteCommand.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateSettingsPatch: Validator<SettingsPatch>;
export declare const validateSettingsPatchForMachine: Validator<SettingsPatchForMachine>;
export declare const validateSettingsPatchForProject: Validator<SettingsPatchForProject>;
export declare const validateSettingsPatchForRole: Validator<SettingsPatchForRole>;
export declare const validateSettingsPatchForSession: Validator<SettingsPatchForSession>;
export declare const validateSettingsPatchForStage: Validator<SettingsPatchForStage>;
export declare const validateSettingsPatchForUser: Validator<SettingsPatchForUser>;
export declare const validateSettingsPatchForWorkType: Validator<SettingsPatchForWorkType>;
export declare const validateSettingsWriteCommand: Validator<SettingsWriteCommand>;
