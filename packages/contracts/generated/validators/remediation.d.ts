import type { ErrorObject } from "ajv";
import type { QuarantineDisposition } from "../types/remediation/QuarantineDisposition.ts";
import type { QuarantineRequest } from "../types/remediation/QuarantineRequest.ts";
import type { RebuildDerivedDisposition } from "../types/remediation/RebuildDerivedDisposition.ts";
import type { RebuildDerivedRequest } from "../types/remediation/RebuildDerivedRequest.ts";
import type { RemediationDisposition } from "../types/remediation/RemediationDisposition.ts";
import type { RotationVerificationDisposition } from "../types/remediation/RotationVerificationDisposition.ts";
import type { RotationVerificationRequest } from "../types/remediation/RotationVerificationRequest.ts";
import type { ScannerRuleId } from "../types/remediation/ScannerRuleId.ts";
import type { SecretDetectedEvent } from "../types/remediation/SecretDetectedEvent.ts";
import type { TombstoneDisposition } from "../types/remediation/TombstoneDisposition.ts";
import type { TombstoneRequest } from "../types/remediation/TombstoneRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateQuarantineDisposition: Validator<QuarantineDisposition>;
export declare const validateQuarantineRequest: Validator<QuarantineRequest>;
export declare const validateRebuildDerivedDisposition: Validator<RebuildDerivedDisposition>;
export declare const validateRebuildDerivedRequest: Validator<RebuildDerivedRequest>;
export declare const validateRemediationDisposition: Validator<RemediationDisposition>;
export declare const validateRotationVerificationDisposition: Validator<RotationVerificationDisposition>;
export declare const validateRotationVerificationRequest: Validator<RotationVerificationRequest>;
export declare const validateScannerRuleId: Validator<ScannerRuleId>;
export declare const validateSecretDetectedEvent: Validator<SecretDetectedEvent>;
export declare const validateTombstoneDisposition: Validator<TombstoneDisposition>;
export declare const validateTombstoneRequest: Validator<TombstoneRequest>;
