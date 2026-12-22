import { type Instant, validateId, validateInstant } from "@acharapakha/factory-contracts";
import { validTraceId } from "./context.ts";

type Verify = (ids: readonly string[]) => Promise<boolean>;
export interface TelemetryRemediationInput {
  readonly detectedAt: Instant;
  readonly traceIds?: readonly string[];
  readonly streamIds?: readonly string[];
  readonly traceRetentionMs?: number;
  readonly backendDelete?: Verify;
  readonly rotateAndPurge?: Verify;
}

type Traces = { readonly traceIds: readonly string[] } & (
  | { readonly outcome: "deleted" }
  | { readonly outcome: "expires_at"; readonly expiresAt: Instant }
  | { readonly outcome: "delete_failed_disclosed"; readonly expiresAt: Instant; readonly errorCode: "delete_failed" }
);
type Logs = { readonly streamIds: readonly string[] } & (
  | { readonly outcome: "rotated_and_purged" }
  | { readonly outcome: "unremediable_recorded"; readonly errorCode: "purge_unsupported" | "purge_failed" }
);
export interface TelemetryRemediationRecord {
  readonly traces?: Traces;
  readonly logs?: Logs;
  readonly requiresDisclosure: boolean;
}

async function verified(action: Verify, ids: readonly string[]): Promise<boolean> {
  try {
    return (await action(ids)) === true;
  } catch {
    return false;
  }
}

/** Only for copies already outside the process. Backend failures carry no backend text. */
export async function buildTelemetryRemediationRecord(
  input: TelemetryRemediationInput,
): Promise<TelemetryRemediationRecord> {
  const { detectedAt, traceRetentionMs = 7 * 86400000, backendDelete, rotateAndPurge } = input;
  const traceIds = Object.freeze([...(input.traceIds ?? [])]);
  const streamIds = Object.freeze([...(input.streamIds ?? [])]);
  if (
    !validateInstant(detectedAt) ||
    !Number.isSafeInteger(traceRetentionMs) ||
    traceRetentionMs <= 0 ||
    (input.traceIds !== undefined && !Array.isArray(input.traceIds)) ||
    (input.streamIds !== undefined && !Array.isArray(input.streamIds)) ||
    !traceIds.every(validTraceId) ||
    !streamIds.every((id) => validateId(id)) ||
    traceIds.length + streamIds.length === 0
  )
    throw new Error("invalid telemetry remediation input");
  const expiresAt = new Date(Date.parse(detectedAt) + traceRetentionMs).toISOString();
  if (!validateInstant(expiresAt)) throw new Error("invalid trace retention");
  let traces: Traces | undefined;
  let logs: Logs | undefined;
  if (traceIds.length)
    traces =
      backendDelete === undefined
        ? { traceIds, outcome: "expires_at", expiresAt }
        : (await verified(backendDelete, traceIds))
          ? { traceIds, outcome: "deleted" }
          : { traceIds, outcome: "delete_failed_disclosed", expiresAt, errorCode: "delete_failed" };
  if (streamIds.length)
    logs =
      rotateAndPurge && (await verified(rotateAndPurge, streamIds))
        ? { streamIds, outcome: "rotated_and_purged" }
        : {
            streamIds,
            outcome: "unremediable_recorded",
            errorCode: rotateAndPurge ? "purge_failed" : "purge_unsupported",
          };
  return {
    ...(traces && { traces }),
    ...(logs && { logs }),
    requiresDisclosure:
      (traces !== undefined && traces.outcome !== "deleted") || logs?.outcome === "unremediable_recorded",
  };
}
