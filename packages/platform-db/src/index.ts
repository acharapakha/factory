import { gate } from "./runner.ts";
import { compile, type Service } from "./schema.ts";

export function readiness(role: Service) {
  return gate(compile(), role);
}

export type { ProjectContext } from "./bindings.ts";
export { lastingFailure } from "./failures.ts";
export { listPositions, openRepositories, readLedger, recordActivity } from "./repositories/activity.ts";
export {
  bindRunToken,
  readChangeSummary,
  readLaunchContent,
  recordAssembly,
  recordChangeSummary,
  recordTranscript,
} from "./repositories/assemblies.ts";
export {
  type AdmitCapacityOptions,
  admitCapacitySlot,
  type CapacityPoolInput,
  readCapacityPools,
  recordCapacityPool,
  releaseCapacitySlot,
} from "./repositories/capacity.ts";
export { bindBatch, commitTurn, readBinding, stageMessage } from "./repositories/channel.ts";
export { listCitations, recordCitation } from "./repositories/citations.ts";
export type { Artifact, LedgerEntry } from "./repositories/evidence.ts";
export { readItem, readStageOutputs, recordItemTransition } from "./repositories/items.ts";
export type { Intent } from "./repositories/outbox.ts";
export {
  hasOpenItems,
  type OwnerLayer,
  type ProjectClaim,
  type ProjectDirectory,
  type ProjectIdentities,
  type ProjectPosition,
  type ProjectSetup,
  ProvisionError,
  type ResolvedSettings,
  readActiveRelease,
  readProjectSetup,
  type StoredSetup,
} from "./repositories/projects.ts";
export { acceptCommand } from "./repositories/receipts.ts";
export {
  type RuntimeProfile,
  type RuntimeReleaseInput,
  type RuntimeReleaseRecord,
  readItemManifest,
  readRuntimeProfile,
  readRuntimeRelease,
  readStageRuntime,
  recordItemManifest,
  recordRuntimeRelease,
  recordStageRuntime,
  revokeRuntimeRelease,
  type StageRuntimePinOptions,
} from "./repositories/releases.ts";
export { abandonTurn, fenceAttempt, readTurn, recordRunTransition, reserveTurn } from "./repositories/runs.ts";
export {
  readSettingsLayer,
  recordSettingsLayer,
  recordSnapshot,
  type SettingsLayerRevision,
  type SnapshotLayers,
  type SnapshotPlacement,
} from "./repositories/settings.ts";
