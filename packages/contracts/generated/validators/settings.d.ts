import type { ErrorObject } from "ajv";
import type { DelegationSettings } from "../types/settings/DelegationSettings.ts";
import type { EnrollmentCheck } from "../types/settings/EnrollmentCheck.ts";
import type { EnrollmentControl } from "../types/settings/EnrollmentControl.ts";
import type { InstanceSettingsChallenge } from "../types/settings/InstanceSettingsChallenge.ts";
import type { IssueInstanceSettingsChallenge } from "../types/settings/IssueInstanceSettingsChallenge.ts";
import type { IssueSettingsChallenge } from "../types/settings/IssueSettingsChallenge.ts";
import type { ItemExtensionReceipt } from "../types/settings/ItemExtensionReceipt.ts";
import type { ItemExtensionRequest } from "../types/settings/ItemExtensionRequest.ts";
import type { PolicyWidenDelta } from "../types/settings/PolicyWidenDelta.ts";
import type { ProjectEffectiveSettings } from "../types/settings/ProjectEffectiveSettings.ts";
import type { ProjectSettingOrigin } from "../types/settings/ProjectSettingOrigin.ts";
import type { ProjectSettingsQuery } from "../types/settings/ProjectSettingsQuery.ts";
import type { SettingsApplyPoint } from "../types/settings/SettingsApplyPoint.ts";
import type { SettingsChallenge } from "../types/settings/SettingsChallenge.ts";
import type { SettingsKey } from "../types/settings/SettingsKey.ts";
import type { SettingsKeyProvenance } from "../types/settings/SettingsKeyProvenance.ts";
import type { SettingsLayer } from "../types/settings/SettingsLayer.ts";
import type { SettingsProvenance } from "../types/settings/SettingsProvenance.ts";
import type { SettingsSnapshot } from "../types/settings/SettingsSnapshot.ts";
import type { SettingsSnapshotActivatedEvent } from "../types/settings/SettingsSnapshotActivatedEvent.ts";
import type { SettingsSnapshotRequest } from "../types/settings/SettingsSnapshotRequest.ts";
import type { SettingsSnapshotResult } from "../types/settings/SettingsSnapshotResult.ts";
import type { SettingsValues } from "../types/settings/SettingsValues.ts";
import type { VerifySettingsChallenge } from "../types/settings/VerifySettingsChallenge.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateDelegationSettings: Validator<DelegationSettings>;
export declare const validateEnrollmentCheck: Validator<EnrollmentCheck>;
export declare const validateEnrollmentControl: Validator<EnrollmentControl>;
export declare const validateInstanceSettingsChallenge: Validator<InstanceSettingsChallenge>;
export declare const validateIssueInstanceSettingsChallenge: Validator<IssueInstanceSettingsChallenge>;
export declare const validateIssueSettingsChallenge: Validator<IssueSettingsChallenge>;
export declare const validateItemExtensionReceipt: Validator<ItemExtensionReceipt>;
export declare const validateItemExtensionRequest: Validator<ItemExtensionRequest>;
export declare const validatePolicyWidenDelta: Validator<PolicyWidenDelta>;
export declare const validateProjectEffectiveSettings: Validator<ProjectEffectiveSettings>;
export declare const validateProjectSettingOrigin: Validator<ProjectSettingOrigin>;
export declare const validateProjectSettingsQuery: Validator<ProjectSettingsQuery>;
export declare const validateSettingsApplyPoint: Validator<SettingsApplyPoint>;
export declare const validateSettingsChallenge: Validator<SettingsChallenge>;
export declare const validateSettingsKey: Validator<SettingsKey>;
export declare const validateSettingsKeyProvenance: Validator<SettingsKeyProvenance>;
export declare const validateSettingsLayer: Validator<SettingsLayer>;
export declare const validateSettingsProvenance: Validator<SettingsProvenance>;
export declare const validateSettingsSnapshot: Validator<SettingsSnapshot>;
export declare const validateSettingsSnapshotActivatedEvent: Validator<SettingsSnapshotActivatedEvent>;
export declare const validateSettingsSnapshotRequest: Validator<SettingsSnapshotRequest>;
export declare const validateSettingsSnapshotResult: Validator<SettingsSnapshotResult>;
export declare const validateSettingsValues: Validator<SettingsValues>;
export declare const validateVerifySettingsChallenge: Validator<VerifySettingsChallenge>;
