import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { Ref } from "../common/Ref.ts";
import type { SettingsProvenance } from "../settings/SettingsProvenance.ts";
import type { SettingsValues } from "../settings/SettingsValues.ts";

/**
 * The result of settings.snapshot.v1: the immutable snapshot a workflow records, with the layer revisions it was resolved from and the effective scope (with the machine whenever machine-specific resolution applied). A recorded snapshot never exempts a live call from current policy.
 */
export interface SettingsSnapshotResult {
  snapshotRef: Ref;
  snapshotHash: Digest;
  policyVersion: number;
  layerRevisionRefs: Ref[];
  /**
   * The scope the values were resolved for; machineId is present when machine-specific keys were resolved.
   */
  effectiveScope: {
    projectId: ProjectId;
    machineId?: Id;
  };
  values: SettingsValues;
  provenance: SettingsProvenance;
}
