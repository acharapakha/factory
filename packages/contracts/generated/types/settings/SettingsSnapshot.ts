import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SettingsProvenance } from "../settings/SettingsProvenance.ts";
import type { SettingsValues } from "../settings/SettingsValues.ts";

/**
 * An immutable resolved settings snapshot, keyed (projectId, machineId, revision); revision is monotonic per (projectId, machineId). policyVersion and policyHash are machine-independent: policy keys are never set at the machine layer.
 */
export interface SettingsSnapshot {
  snapshotHash: Digest;
  policyHash: Digest;
  policyVersion: number;
  projectId: ProjectId;
  machineId: Id;
  revision: number;
  resolvedAt: Instant;
  values: SettingsValues;
  provenance: SettingsProvenance;
}
