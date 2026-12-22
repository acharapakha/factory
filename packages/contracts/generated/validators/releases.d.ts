import type { ErrorObject } from "ajv";
import type { AdmissionScope } from "../types/releases/AdmissionScope.ts";
import type { Cohort } from "../types/releases/Cohort.ts";
import type { CompatibilityEvidence } from "../types/releases/CompatibilityEvidence.ts";
import type { ComponentRef } from "../types/releases/ComponentRef.ts";
import type { ItemManifest } from "../types/releases/ItemManifest.ts";
import type { MigrationDisposition } from "../types/releases/MigrationDisposition.ts";
import type { MigrationRequest } from "../types/releases/MigrationRequest.ts";
import type { ResolutionScope } from "../types/releases/ResolutionScope.ts";
import type { RuntimeManifest } from "../types/releases/RuntimeManifest.ts";
import type { RuntimeResolution } from "../types/releases/RuntimeResolution.ts";
import type { SessionAssembly } from "../types/releases/SessionAssembly.ts";
import type { StageRuntime } from "../types/releases/StageRuntime.ts";
import type { VersionSetAdvanced } from "../types/releases/VersionSetAdvanced.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAdmissionScope: Validator<AdmissionScope>;
export declare const validateCohort: Validator<Cohort>;
export declare const validateCompatibilityEvidence: Validator<CompatibilityEvidence>;
export declare const validateComponentRef: Validator<ComponentRef>;
export declare const validateItemManifest: Validator<ItemManifest>;
export declare const validateMigrationDisposition: Validator<MigrationDisposition>;
export declare const validateMigrationRequest: Validator<MigrationRequest>;
export declare const validateResolutionScope: Validator<ResolutionScope>;
export declare const validateRuntimeManifest: Validator<RuntimeManifest>;
export declare const validateRuntimeResolution: Validator<RuntimeResolution>;
export declare const validateSessionAssembly: Validator<SessionAssembly>;
export declare const validateStageRuntime: Validator<StageRuntime>;
export declare const validateVersionSetAdvanced: Validator<VersionSetAdvanced>;
