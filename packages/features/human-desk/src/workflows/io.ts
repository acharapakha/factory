// implementActivity validates both sides of each call. Check the fields used for decisions
// here as well, including identities that a single schema cannot bind across a call.
import type {
  ExternalObservation,
  HumanStepObservationRequest,
  HumanStepStart,
  HumanStepWithdrawnSignal,
  PublishOwnerRequest,
  RecordReportReceipt,
  RecordReportRequest,
  RecordStepRequest,
  StepNotificationRequest,
  StepProgress,
} from "@acharapakha/factory-contracts";
import { type ActivityOptions, ApplicationFailure } from "@temporalio/workflow";
import { callActivity } from "./generated/calls.ts";
import { id, object } from "./inputs.ts";

const control: ActivityOptions = {
  startToCloseTimeout: "1m",
  retry: {
    maximumInterval: "1m",
    nonRetryableErrorTypes: [
      "invalid_request",
      "contract_violation",
      "access_denied",
      "IDEMPOTENCY_CONFLICT",
      "UNVERIFIED_CLOSING_EVIDENCE",
    ],
  },
};

export function invalidReply(): never {
  throw ApplicationFailure.nonRetryable("Invalid human step activity result", "contract_violation");
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function schedule(value: unknown): value is [number, ...number[]] {
  return Array.isArray(value) && value.length > 0 && value.every(positive);
}

export async function open(start: HumanStepStart) {
  const result = await callActivity("humanDesk.openStep.v1", control, start);
  if (
    !object(result) ||
    result.stepId !== start.stepId ||
    !id(result.instructionsRef) ||
    !schedule(result.remindAfterMs) ||
    !schedule(result.recheckAfterMs) ||
    !positive(result.reconcileIntervalMs)
  )
    invalidReply();
  const { remindAfterMs, recheckAfterMs, reconcileIntervalMs } = result;
  return { stepId: start.stepId, remindAfterMs, recheckAfterMs, reconcileIntervalMs };
}

// nextCheck performs the full domain validation before using an observation as evidence.
function observationFor(value: unknown, stepId: string): value is ExternalObservation {
  if (!object(value) || value.stepId !== stepId || typeof value.observedAt !== "string") return false;
  if (value.variant === "unavailable") return typeof value.cause === "string";
  if (!id(value.evidenceRef)) return false;
  return (
    value.variant === "met" ||
    value.variant === "not_found" ||
    (value.variant === "unmet" &&
      Array.isArray(value.diagnosis) &&
      value.diagnosis.length > 0 &&
      typeof value.digest === "string" &&
      /^sha256:[0-9a-f]{64}$/.test(value.digest))
  );
}

export async function observe(request: HumanStepObservationRequest) {
  const result = await callActivity("humanDesk.observeStep.v1", control, request);
  if (!observationFor(result, request.stepId)) invalidReply();
  return result;
}

export async function notify(request: StepNotificationRequest) {
  const result = await callActivity("humanDesk.notifyStep.v1", control, request);
  if (!object(result) || !id(result.notificationId) || typeof result.sentAt !== "string") invalidReply();
}

export async function judge(request: RecordReportRequest): Promise<RecordReportReceipt> {
  const result = await callActivity("humanDesk.recordReport.v1", control, request);
  if (
    !object(result) ||
    !positive(result.reportSeq) ||
    (result.disposition !== "accepted" && result.disposition !== "report_while_checking")
  )
    invalidReply();
  return { reportSeq: result.reportSeq, disposition: result.disposition };
}

export async function publish(request: PublishOwnerRequest) {
  const result = await callActivity("messaging.publishOwner.v1", control, request);
  if (!object(result)) invalidReply();
  if (result.variant !== "posted")
    throw ApplicationFailure.nonRetryable("Human report was not posted", "publication_failed");
  if (result.messageId !== request.messageId) invalidReply();
}

export async function withdraw(request: HumanStepWithdrawnSignal) {
  const result = await callActivity("humanDesk.withdrawWaiter.v1", control, request);
  if (!object(result) || (result.variant !== "no_waiters" && result.variant !== "waiters_remain")) invalidReply();
  return result.variant;
}

export async function record(request: RecordStepRequest) {
  const result = await callActivity("humanDesk.recordStep.v1", control, request);
  if (!object(result) || result.stepId !== request.stepId || !id(result.factRef)) invalidReply();
}

export async function progress(request: StepProgress) {
  const result = await callActivity("humanDesk.progressStep.v1", control, request);
  if (!object(result) || result.stepId !== request.stepId || result.state !== request.state) invalidReply();
}
