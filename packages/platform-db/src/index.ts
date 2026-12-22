import { gate } from "./runner.ts";
import { compile, type Service } from "./schema.ts";

export function readiness(role: Service) {
  return gate(compile(), role);
}

export type { ProjectContext } from "./bindings.ts";
export { listPositions, openRepositories, readLedger, recordActivity } from "./repositories/activity.ts";
export {
  type AdmitCapacityOptions,
  admitCapacitySlot,
  type CapacityPoolInput,
  listUsageEntries,
  type QuotaObservationOptions,
  readCapacityPools,
  readQuotaState,
  recordCapacityPool,
  recordQuotaObservation,
  recordUsageEntry,
  releaseCapacitySlot,
} from "./repositories/capacity.ts";
export { listCitations, recordCitation } from "./repositories/citations.ts";
export type { Artifact, LedgerEntry } from "./repositories/evidence.ts";
export { readItem, readStageOutputs, recordItemTransition } from "./repositories/items.ts";
export type { Intent } from "./repositories/outbox.ts";
export { acceptCommand } from "./repositories/receipts.ts";
export {
  type RuntimeProfile,
  type RuntimeReleaseInput,
  type RuntimeReleaseRecord,
  readItemManifest,
  readRuntimeProfile,
  readStageRuntime,
  recordItemManifest,
  recordRuntimeRelease,
  recordStageRuntime,
  revokeRuntimeRelease,
  type StageRuntimePinOptions,
} from "./repositories/releases.ts";
export {
  readSettingsLayer,
  recordSettingsLayer,
  recordSnapshot,
  type SettingsLayerRevision,
  type SnapshotLayers,
  type SnapshotPlacement,
} from "./repositories/settings.ts";
