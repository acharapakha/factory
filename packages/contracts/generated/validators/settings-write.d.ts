import type { ErrorObject } from "ajv";
import type { UpdateMachineSettings } from "../types/settings/UpdateMachineSettings.ts";
import type { UpdateProjectSettings } from "../types/settings/UpdateProjectSettings.ts";
import type { UpdateUserSettings } from "../types/settings/UpdateUserSettings.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateUpdateMachineSettings: Validator<UpdateMachineSettings>;
export declare const validateUpdateProjectSettings: Validator<UpdateProjectSettings>;
export declare const validateUpdateUserSettings: Validator<UpdateUserSettings>;
