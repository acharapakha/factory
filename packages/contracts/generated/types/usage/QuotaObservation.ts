import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { MeasurementQuality } from "../usage/MeasurementQuality.ts";

/**
 * The result of session.pollQuota.v1 and the input of usage.observe.v1: what one poll saw of a provider account, with its origin and measurement quality, or that the provider gave no quota reading. Accounting assigns the revision when it accepts it.
 */
export type QuotaObservation =
  | {
      variant: "observed";
      provider: string;
      providerAccountRef: Id;
      observedAt: Instant;
      origin: "rpc" | "cli_command" | "stream";
      windows: {
        kind: string;
        remaining?: number;
        unit: "percent" | "tokens" | "requests" | "unknown";
        resetsAt?: Instant;
        limitReached: boolean;
      }[];
      measurementQuality: MeasurementQuality;
      evidenceRef: Id;
    }
  | {
      variant: "unavailable";
      provider: string;
      providerAccountRef: Id;
      observedAt: Instant;
    };
