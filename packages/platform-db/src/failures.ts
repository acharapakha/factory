import { TransactionError } from "./transaction.ts";

const codes = [
  "attempt_superseded",
  "IDEMPOTENCY_CONFLICT",
  "runtime_revoked",
  "EMPTY_ACTIVE_BINDING",
  "stale_revision",
];

/** The code of a failure that the same call would meet again, or undefined when a retry can help. */
export function lastingFailure(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error instanceof TransactionError) {
    if (error.code === "not_found") return "access_denied";
    return error.code === "rejected" ? "invalid_request" : undefined;
  }
  // The shared layer moved between two reads.
  if (error.message === "STALE_SHARED_LAYER") return undefined;
  return codes.includes(error.message) ? error.message : "invalid_request";
}
