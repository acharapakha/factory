import type { ErrorObject } from "ajv";
import type { EffectiveSettings } from "../types/settings/EffectiveSettings.ts";
import type { InstanceSettingsExplainRequest } from "../types/settings/InstanceSettingsExplainRequest.ts";
import type { SettingsExplainRequest } from "../types/settings/SettingsExplainRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateEffectiveSettings: Validator<EffectiveSettings>;
export declare const validateInstanceSettingsExplainRequest: Validator<InstanceSettingsExplainRequest>;
export declare const validateSettingsExplainRequest: Validator<SettingsExplainRequest>;
