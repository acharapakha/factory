import { gate } from "./runner.ts";
import { compile, type Service } from "./schema.ts";

export function readiness(role: Service) {
  return gate(compile(), role);
}

export type { ProjectContext } from "./bindings.ts";
export { listPositions, openRepositories, readLedger, recordActivity } from "./repositories/activity.ts";
export { listCitations, recordCitation } from "./repositories/citations.ts";
export type { Artifact, LedgerEntry } from "./repositories/evidence.ts";
export { readItem, readStageOutputs, recordItemTransition } from "./repositories/items.ts";
export type { Intent } from "./repositories/outbox.ts";
export { acceptCommand } from "./repositories/receipts.ts";
export { listRelayProblems, pollRelay, type RelayAnswer, type RelayTargets, relayOnce } from "./repositories/relay.ts";
export {
  readSettingsLayer,
  recordSettingsLayer,
  recordSnapshot,
  type SettingsLayerRevision,
  type SnapshotLayers,
  type SnapshotPlacement,
} from "./repositories/settings.ts";
