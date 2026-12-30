import type { ErrorObject } from "ajv";
import type { AddOwnInput } from "../types/configuration/AddOwnInput.ts";
import type { ChooseNewVersionInput } from "../types/configuration/ChooseNewVersionInput.ts";
import type { ChooseNewVersionResult } from "../types/configuration/ChooseNewVersionResult.ts";
import type { ComposeConfiguration } from "../types/configuration/ComposeConfiguration.ts";
import type { ConfigurationPreview } from "../types/configuration/ConfigurationPreview.ts";
import type { EnrollmentPrepare } from "../types/configuration/EnrollmentPrepare.ts";
import type { NewVersion } from "../types/configuration/NewVersion.ts";
import type { OwnChange } from "../types/configuration/OwnChange.ts";
import type { OwnList } from "../types/configuration/OwnList.ts";
import type { ProjectConfiguration } from "../types/configuration/ProjectConfiguration.ts";
import type { UndoOwnInput } from "../types/configuration/UndoOwnInput.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAddOwnInput: Validator<AddOwnInput>;
export declare const validateChooseNewVersionInput: Validator<ChooseNewVersionInput>;
export declare const validateChooseNewVersionResult: Validator<ChooseNewVersionResult>;
export declare const validateComposeConfiguration: Validator<ComposeConfiguration>;
export declare const validateConfigurationPreview: Validator<ConfigurationPreview>;
export declare const validateEnrollmentPrepare: Validator<EnrollmentPrepare>;
export declare const validateNewVersion: Validator<NewVersion>;
export declare const validateOwnChange: Validator<OwnChange>;
export declare const validateOwnList: Validator<OwnList>;
export declare const validateProjectConfiguration: Validator<ProjectConfiguration>;
export declare const validateUndoOwnInput: Validator<UndoOwnInput>;
