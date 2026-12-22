import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyRuntimeError,
  type RuntimeErrorReport,
  type TurnExecutionState,
  turnExecutionTransition,
} from "../src/index.ts";
import { accept, F1, T1 } from "./fixtures.ts";

const PRESENTING: TurnExecutionState = { tag: "presenting", turn: T1, fence: F1, batchId: "batch-1" };

/** Reduces the emitted `turnEvents` through `turnExecutionTransition` starting from `presenting`. */
function reduceLoss(report: RuntimeErrorReport): TurnExecutionState {
  const mapped = classifyRuntimeError(report);
  let current: TurnExecutionState = PRESENTING;
  for (const type of mapped.turnEvents) {
    current = accept(turnExecutionTransition, current, { type }).state;
  }
  return current;
}

// Why: proven loss before submission stays in presenting and reduces crash_before_input or adapter_incompatible,
// while any known or possible submission reduces adapter_turn_started first and then the executing loss event.
test("submission phase selects presenting vs executing loss events that turnExecutionTransition accepts", () => {
  const beforeCrash = classifyRuntimeError({
    kind: "process_killed",
    submissionPhase: "before_input",
  });
  assert.deepEqual(beforeCrash, {
    errorClass: "transient",
    inputPossiblySent: false,
    retryable: true,
    turnEvents: ["crash_before_input"],
  });
  assert.deepEqual(reduceLoss({ kind: "process_killed", submissionPhase: "before_input" }), {
    tag: "recovering_handoff",
    turn: T1,
    fence: F1,
    cause: "crash_before_input",
  });

  const beforeIncompatible = classifyRuntimeError({
    kind: "protocol_mismatch",
    submissionPhase: "before_input",
  });
  assert.deepEqual(beforeIncompatible, {
    errorClass: "adapter_incompatible",
    inputPossiblySent: false,
    retryable: false,
    turnEvents: ["adapter_incompatible"],
    failoverCause: "adapter_incompatible",
    healthEvent: "cli_changed_self_test_failed",
  });
  assert.deepEqual(reduceLoss({ kind: "protocol_mismatch", submissionPhase: "before_input" }), {
    tag: "recovering_handoff",
    turn: T1,
    fence: F1,
    cause: "adapter_incompatible",
  });

  const killedMidTurn = classifyRuntimeError({
    kind: "process_killed",
    submissionPhase: "submitted",
  });
  assert.deepEqual(killedMidTurn, {
    errorClass: "transient",
    inputPossiblySent: true,
    retryable: false,
    turnEvents: ["adapter_turn_started", "process_killed"],
  });
  assert.deepEqual(reduceLoss({ kind: "process_killed", submissionPhase: "submitted" }), {
    tag: "recovering_handoff",
    turn: T1,
    fence: F1,
    cause: "process_killed",
  });
});

// Why: a timeout or heartbeat loss is always ambiguous, never proof that input was unseen; even if reported as
// before_input it must mark inputPossiblySent true, disallow direct retry, and reduce adapter_turn_started then heartbeat_lost.
test("timeouts and heartbeat losses are always treated as possibly submitted and never retryable", () => {
  for (const kind of ["timeout", "heartbeat_lost"] as const) {
    for (const submissionPhase of ["before_input", "unknown", "submitted"] as const) {
      const mapped = classifyRuntimeError({ kind, submissionPhase });
      assert.deepEqual(
        mapped,
        {
          errorClass: "transient",
          inputPossiblySent: true,
          retryable: false,
          turnEvents: ["adapter_turn_started", "heartbeat_lost"],
        },
        `${kind} × ${submissionPhase}`,
      );
      assert.deepEqual(reduceLoss({ kind, submissionPhase }), {
        tag: "recovering_handoff",
        turn: T1,
        fence: F1,
        cause: "heartbeat_lost",
      });
    }
  }
});

// Why: any error after input may have been sent must never report retryable: true, even for transient failures;
// only proven pre-submission transient failures are directly retryable.
test("errors after input may have been sent never report retryable", () => {
  const kinds = ["runtime_error", "process_killed", "heartbeat_lost", "timeout", "protocol_mismatch"] as const;
  const classes = [undefined, "transient", "auth", "adapter_incompatible", "fatal"] as const;
  const phases = [undefined, "before_input", "submitted", "unknown"] as const;
  for (const kind of kinds) {
    for (const errorClass of classes) {
      for (const submissionPhase of phases) {
        const mapped = classifyRuntimeError({
          kind,
          ...(errorClass !== undefined ? { errorClass } : {}),
          ...(submissionPhase !== undefined ? { submissionPhase } : {}),
        });
        if (mapped.inputPossiblySent) {
          assert.equal(
            mapped.retryable,
            false,
            `${kind}/${String(errorClass)}/${String(submissionPhase)} cannot be retryable when inputPossiblySent`,
          );
        }
      }
    }
  }
});

// Why: only transient errors are retryable on the same profile; auth, adapter_incompatible and fatal errors are not,
// and missing or unrecognised error fields fail closed as non-retryable fatal errors with inputPossiblySent true.
test("auth, adapter_incompatible, fatal and malformed reports are non-retryable and fail closed", () => {
  const auth = classifyRuntimeError({ kind: "runtime_error", errorClass: "auth", submissionPhase: "submitted" });
  assert.equal(auth.retryable, false);
  assert.equal(auth.errorClass, "auth");
  assert.deepEqual(auth.turnEvents, ["adapter_turn_started", "adapter_error"]);

  const incompatibleMidTurn = classifyRuntimeError({
    kind: "runtime_error",
    errorClass: "adapter_incompatible",
    submissionPhase: "submitted",
  });
  assert.deepEqual(incompatibleMidTurn, {
    errorClass: "adapter_incompatible",
    inputPossiblySent: true,
    retryable: false,
    turnEvents: ["adapter_turn_started", "adapter_error"],
    failoverCause: "adapter_incompatible",
    healthEvent: "cli_changed_self_test_failed",
  });

  const fatalMissingPhase = classifyRuntimeError({ kind: "runtime_error", errorClass: "fatal" });
  assert.deepEqual(fatalMissingPhase, {
    errorClass: "fatal",
    inputPossiblySent: true,
    retryable: false,
    turnEvents: ["adapter_turn_started", "adapter_error"],
  });

  // Missing errorClass on runtime_error fails closed as fatal + inputPossiblySent.
  const missingClass = classifyRuntimeError({ kind: "runtime_error", submissionPhase: "before_input" });
  assert.deepEqual(missingClass, {
    errorClass: "fatal",
    inputPossiblySent: true,
    retryable: false,
    turnEvents: ["adapter_turn_started", "adapter_error"],
  });
});
