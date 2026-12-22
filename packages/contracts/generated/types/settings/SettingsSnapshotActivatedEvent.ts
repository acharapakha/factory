import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { SettingsKey } from "../settings/SettingsKey.ts";

/**
 * The payload of the settings.snapshot_activated.v1 event: a committed settings revision, with the keys it tightened (live at the next check), loosened (at their declared apply point) and applied immediately, and any binding removals.
 */
export interface SettingsSnapshotActivatedEvent {
  eventId: Id;
  projectId: ProjectId;
  machineId?: Id;
  prevSnapshotHash: Digest;
  nextSnapshotHash: Digest;
  policyHash: Digest;
  policyVersion: number;
  tightenedKeys: SettingsKey[];
  loosenedKeys: SettingsKey[];
  immediateKeys: SettingsKey[];
  bindingRemovals: {
    role: string;
    /**
     * @minItems 1
     */
    removedProviders: string[];
    mode: "drain" | "stop_now";
  }[];
}
