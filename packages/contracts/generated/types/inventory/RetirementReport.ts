import type { Id } from "../common/Id.ts";
import type { ContractConsumer } from "../inventory/ContractConsumer.ts";
import type { HistoricalRepresentation } from "../inventory/HistoricalRepresentation.ts";

/**
 * The compatibility report the release preflight reads before retiring a contract family and major. The three retirement checks are independent: the major has left the public window, no live consumer remains and every retained representation stays readable. decision retire needs all three and no unresolved dependency (rule retirement-decision); every live consumer is of this family and major (rule retirement-consumers-bound) and appears once (rule consumers-distinct).
 */
export interface RetirementReport {
  family: string;
  major: number;
  candidateRelease: Id;
  publicWindowCheck: "passed" | "failed";
  liveConsumers: ContractConsumer[];
  historicalRepresentations: HistoricalRepresentation[];
  compatibilityEvidenceRefs: Id[];
  unresolvedDependencies: Id[];
  decision: "retire" | "blocked";
}
