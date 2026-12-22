import type { AttemptId } from "../common/AttemptId.ts";
import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { Money } from "../common/Money.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { RunId } from "../common/RunId.ts";
import type { MeasurementQuality } from "../usage/MeasurementQuality.ts";

/**
 * One measured, reported or estimated use of a provider account by a run. An unknown cost is absent, never zero and never null. A correction is a new entry naming the entry it corrects in correctionOf, never itself (rule usage-correction); readers apply it once. A history of entries is checked as a whole by checkUsageCorrections (rule correction-chain). observationRef names the observation it was measured from, which keeps its RPC, CLI or stream origin.
 */
export interface UsageEntry {
  usageId: Id;
  projectId: ProjectId;
  itemId: ItemId;
  runId: RunId;
  attemptId?: AttemptId;
  providerAccountRef: Id;
  observationRef: Id;
  quantity: number;
  unit: string;
  cost?: Money;
  measurementQuality: MeasurementQuality;
  correctionOf?: Id;
}
