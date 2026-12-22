// Provider-neutral runtime error classification and turn-loss event mapping.

export type RuntimeErrorClass = "transient" | "auth" | "adapter_incompatible" | "fatal";

export type SubmissionPhase = "before_input" | "submitted" | "unknown";

export type RuntimeFailureKind =
  "runtime_error" | "process_killed" | "heartbeat_lost" | "timeout" | "protocol_mismatch";

export interface RuntimeErrorReport {
  readonly kind: RuntimeFailureKind;
  readonly errorClass?: RuntimeErrorClass;
  readonly submissionPhase?: SubmissionPhase;
  readonly detailCode?: string;
}

export type TurnLossStep =
  | readonly ["crash_before_input"]
  | readonly ["adapter_incompatible"]
  | readonly ["adapter_turn_started", "process_killed"]
  | readonly ["adapter_turn_started", "heartbeat_lost"]
  | readonly ["adapter_turn_started", "adapter_error"];

export interface RuntimeErrorClassification {
  readonly errorClass: RuntimeErrorClass;
  readonly inputPossiblySent: boolean;
  readonly retryable: boolean;
  readonly turnEvents: TurnLossStep;
  readonly failoverCause?: "adapter_incompatible";
  readonly healthEvent?: "cli_changed_self_test_failed";
}

const isRecord = (v: unknown): v is object => typeof v === "object" && v !== null;
const KNOWN_CLASSES: ReadonlySet<RuntimeErrorClass> = new Set(["transient", "auth", "adapter_incompatible", "fatal"]);
const KNOWN_KINDS: ReadonlySet<RuntimeFailureKind> = new Set([
  "runtime_error",
  "process_killed",
  "heartbeat_lost",
  "timeout",
  "protocol_mismatch",
]);

const FAIL_CLOSED: RuntimeErrorClassification = {
  errorClass: "fatal",
  inputPossiblySent: true,
  retryable: false,
  turnEvents: ["adapter_turn_started", "adapter_error"],
};

function resolveClass(report: RuntimeErrorReport): RuntimeErrorClass | null {
  switch (report.kind) {
    case "protocol_mismatch":
      return "adapter_incompatible";
    case "runtime_error":
      return report.errorClass !== undefined && KNOWN_CLASSES.has(report.errorClass) ? report.errorClass : null;
    case "process_killed":
    case "heartbeat_lost":
    case "timeout":
      if (report.errorClass === undefined) return "transient";
      return KNOWN_CLASSES.has(report.errorClass) ? report.errorClass : null;
  }
}

/**
 * Classifies a runtime or host loss report into its canonical error class, whether input could have
 * been seen by the model, whether a direct pre-submission retry is safe on the same profile, and the
 * `turn_execution` events to reduce from `presenting`. Timeouts and unknown phases always assume
 * input was possibly sent, and any possibly-submitted error is never directly retryable.
 */
export function classifyRuntimeError(report: RuntimeErrorReport): RuntimeErrorClassification {
  if (!isRecord(report) || !KNOWN_KINDS.has(report.kind)) return FAIL_CLOSED;
  const errorClass = resolveClass(report);
  if (errorClass === null) return FAIL_CLOSED;

  const isTimeout = report.kind === "timeout" || report.kind === "heartbeat_lost";
  const inputPossiblySent = isTimeout || report.submissionPhase !== "before_input";
  const retryable = errorClass === "transient" && !inputPossiblySent;

  let turnEvents: TurnLossStep;
  if (!inputPossiblySent) {
    turnEvents = errorClass === "adapter_incompatible" ? ["adapter_incompatible"] : ["crash_before_input"];
  } else if (isTimeout) {
    turnEvents = ["adapter_turn_started", "heartbeat_lost"];
  } else if (report.kind === "process_killed" && errorClass === "transient") {
    turnEvents = ["adapter_turn_started", "process_killed"];
  } else {
    turnEvents = ["adapter_turn_started", "adapter_error"];
  }

  if (errorClass === "adapter_incompatible") {
    return {
      errorClass,
      inputPossiblySent,
      retryable,
      turnEvents,
      failoverCause: "adapter_incompatible",
      healthEvent: "cli_changed_self_test_failed",
    };
  }
  return { errorClass, inputPossiblySent, retryable, turnEvents };
}
