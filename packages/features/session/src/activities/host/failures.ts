import { HTTP_STATUS, type ProvisionDisposition, problemType, type TurnLoss } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/activity";
import { RuntimeLoss } from "./execute.ts";
import { Refusal } from "./private.ts";

export function failure(code: string, ...details: unknown[]) {
  const error = ApplicationFailure.nonRetryable(code, code, ...details);
  error.stack = code;
  return error;
}
export function failed(error: unknown): ProvisionDisposition {
  const failingCheck = error instanceof Refusal ? error.message : "preparation_failed";
  const code =
    failingCheck === "attempt_superseded"
      ? "attempt_superseded"
      : failingCheck === "receipt_conflict"
        ? "IDEMPOTENCY_CONFLICT"
        : "invalid_request";
  return {
    variant: "provision_failed",
    failingCheck,
    problem: {
      type: problemType(code),
      code,
      title: "Session preparation refused",
      status: HTTP_STATUS[code],
      retryable: false,
      correlationId: crypto.randomUUID(),
    },
  };
}
/** What a log may say of an unforeseen error: its code or else its class. A message can quote what a run holds. */
export function kindOf(error: unknown) {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (typeof code === "string" && /^[A-Z0-9_]{2,40}$/.test(code)) return code;
  return error instanceof Error ? error.name : "unknown";
}
export function lossOf(error: unknown, started: boolean): TurnLoss {
  // Without a login the account is out of service like any other: the next profile works, and this one is tried again.
  const loggedOut = error instanceof RuntimeLoss && ["login_missing", "login_refused"].includes(error.message);
  const reason = loggedOut
    ? "provider_unavailable"
    : error instanceof RuntimeLoss || error instanceof Refusal
      ? error.message
      : "host_failure";
  return {
    kind: reason === "deadline" ? "timeout" : "runtime_error",
    errorClass:
      error instanceof RuntimeLoss && !loggedOut
        ? error.classification
        : ["deadline", "turn_lost", "stopped", "host_failure", "provider_unavailable"].includes(reason)
          ? "transient"
          : "fatal",
    submissionPhase: started ? "unknown" : "before_input",
    reason,
    ...(reason === "secret_detected" &&
      error instanceof Refusal &&
      typeof error.cause === "string" && { scanDetail: error.cause }),
  };
}
