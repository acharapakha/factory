import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { MeasurementQuality } from "../usage/MeasurementQuality.ts";

/**
 * The observed availability of one provider account, shared by every machine that uses it; accounting is its only writer and scheduling reads it. revision orders accepted observations, so an older or duplicate one never replaces a newer one. A window's remaining can be unknown (absent); limitReached is required on every window, so an observed limit survives a missing remaining. Each window kind appears once (rule keys-distinct), and remaining is stated only in a known unit, at most 100 when a percent (rule quota-window).
 */
export interface QuotaState {
  schemaVersion: number;
  provider: string;
  providerAccountRef: Id;
  revision: number;
  windows: {
    /**
     * The provider-defined interval, such as 5h or 7d.
     */
    kind: string;
    remaining?: number;
    unit: "percent" | "tokens" | "requests" | "unknown";
    resetsAt?: Instant;
    limitReached: boolean;
  }[];
  observedAt: Instant;
  freshness: "fresh" | "stale" | "unknown";
  measurementQuality: MeasurementQuality;
  availability: "available" | "limited" | "unavailable" | "unknown";
  /**
   * The reservation capability the provider has demonstrated; demand estimates are a separate contract.
   */
  reservation: "exact" | "concurrency_only" | "none";
  evidenceRef: Id;
}
