import type { ErrorObject } from "ajv";
import type { CommonPackDefaults } from "../types/packs/CommonPackDefaults.ts";
import type { PackManifest } from "../types/packs/PackManifest.ts";
import type { PolicyPreset } from "../types/packs/PolicyPreset.ts";
import type { RoleDefinition } from "../types/packs/RoleDefinition.ts";
import type { StageBinding } from "../types/packs/StageBinding.ts";
import type { WorkTypeBudget } from "../types/packs/WorkTypeBudget.ts";
import type { WorkTypePackEntry } from "../types/packs/WorkTypePackEntry.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateCommonPackDefaults: Validator<CommonPackDefaults>;
export declare const validatePackManifest: Validator<PackManifest>;
export declare const validatePolicyPreset: Validator<PolicyPreset>;
export declare const validateRoleDefinition: Validator<RoleDefinition>;
export declare const validateStageBinding: Validator<StageBinding>;
export declare const validateWorkTypeBudget: Validator<WorkTypeBudget>;
export declare const validateWorkTypePackEntry: Validator<WorkTypePackEntry>;
