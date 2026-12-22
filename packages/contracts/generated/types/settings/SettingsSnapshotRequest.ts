import type { Id } from "../common/Id.ts";
import type { Ref } from "../common/Ref.ts";
import type { Scope } from "../common/Scope.ts";
import type { SettingsApplyPoint } from "../settings/SettingsApplyPoint.ts";

/**
 * The input of settings.snapshot.v1: resolve the settings in force for a scope at an apply point. A machine ID asks for machine-specific resolution; an expected snapshot reference lets the caller detect a change.
 */
export interface SettingsSnapshotRequest {
  scope: Scope;
  machineId?: Id;
  packRef?: Ref;
  applyPoint: SettingsApplyPoint;
  expectedSnapshotRef?: Ref;
}
