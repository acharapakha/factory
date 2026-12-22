import type { ErrorObject } from "ajv";
import type { ComposeConfiguration } from "../types/configuration/ComposeConfiguration.ts";
import type { ConfigurationPreview } from "../types/configuration/ConfigurationPreview.ts";
import type { EnrollmentPrepare } from "../types/configuration/EnrollmentPrepare.ts";
import type { ProjectConfiguration } from "../types/configuration/ProjectConfiguration.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateComposeConfiguration: Validator<ComposeConfiguration>;
export declare const validateConfigurationPreview: Validator<ConfigurationPreview>;
export declare const validateEnrollmentPrepare: Validator<EnrollmentPrepare>;
export declare const validateProjectConfiguration: Validator<ProjectConfiguration>;
