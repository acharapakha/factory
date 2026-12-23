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
export function lossOf(error: unknown, started: boolean): TurnLoss {
  const reason = error instanceof RuntimeLoss || error instanceof Refusal ? error.message : "host_failure";
  return {
    kind: reason === "deadline" ? "timeout" : "runtime_error",
    errorClass:
      error instanceof RuntimeLoss
        ? error.classification
        : ["deadline", "turn_lost", "stopped", "host_failure"].includes(reason)
          ? "transient"
          : "fatal",
    submissionPhase: started ? "unknown" : "before_input",
    reason,
  };
}
