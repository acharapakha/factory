// Typed activity wrapper and registration: validates input before running the handler and validates
// the result before returning. Does not import Temporal; platform-temporal maps ActivityContractError
// to a non-retryable ApplicationFailure.

import { ACTIVITY_VALIDATORS } from "../documents/activity-validators.ts";
import type { ActivityName, ActivityRef, AllActivities } from "../documents/temporal.ts";
import { type JsonValue, plainJson } from "./canonical.ts";
import { checkSessionProbeResult } from "./rules-probe.ts";
import { checkGateVerdict } from "./rules-ship.ts";

/**
 * Cross-input/output checks that require both the validated input and the validated output. Each finding is
 * `<field or rule>: <what>`; only the part before the colon leaves the process, so no result value can.
 */
const ACTIVITY_PAIR_CHECKS: {
  readonly [N in ActivityName]?: (
    input: Parameters<AllActivities[N]>[0],
    output: Awaited<ReturnType<AllActivities[N]>>,
  ) => readonly string[];
} = {
  "gate.assess.v1": (input, output) => checkGateVerdict(input, output).map((v) => `${v.rule}: ${v.what}`),
  "checkIn.prepare.v1": (input, output) => {
    if (input.triggerId !== undefined && output.triggerId !== input.triggerId)
      return ["triggerId: changed during preparation"];
    if (
      output.offer &&
      ["no_answer", "wait_cycle", "depth_exceeded", "forbidden_config_write"].includes(input.trigger)
    ) {
      return ["offer: an immediate check-in cannot have a collection offer"];
    }
    return [];
  },
  "messaging.bindBatch.v1": (input, output) => {
    const turn = input.logicalTurn;
    const bound = output.logicalTurn;
    if (
      turn.projectId !== bound.projectId ||
      turn.assignmentId !== bound.assignmentId ||
      turn.logicalTurnSeq !== bound.logicalTurnSeq
    ) {
      return ["logicalTurn: the batch belongs to another"];
    }
    if (output.variant !== "empty" && input.objectiveRef !== undefined && input.objectiveRef !== output.objectiveRef) {
      return ["objectiveRef: bound differs from requested"];
    }
    return [];
  },
  "messaging.present.v1": (input, output) =>
    input.batchId === output.batchId ? [] : ["batchId: the presentation names another"],
  "messaging.publishOwner.v1": (input, output) =>
    output.variant === "posted" && input.messageId !== output.messageId ? ["messageId: posted another"] : [],
  "messaging.resolveWait.v1": (input, output) => {
    if (output.askId !== input.questionMessageId) return ["askId: must match questionMessageId"];
    if ("target" in output && output.target.variant === "agent") {
      const turn = output.target.spawnIntent?.requestIdentity.logicalTurn;
      if (turn && (turn.projectId !== input.projectId || turn.assignmentId !== input.assignmentId)) {
        return ["spawnIntent: belongs to another project or assignment"];
      }
    }
    return [];
  },
  "releases.resolveRuntime.v1": (input, output) =>
    output.variant === "revocation_not_affecting" && input.trigger.variant !== "runtime_revoked"
      ? ["trigger: revocation_not_affecting requires runtime_revoked"]
      : [],
  "session.probe.v1": (input, output) => checkSessionProbeResult(input, output).map((v) => `${v.rule}: ${v.what}`),
};

/** Failure codes raised by implementActivity at the activity boundary. */
export type ActivityContractErrorCode = "invalid_request" | "contract_violation";

/**
 * Typed non-retryable error thrown when an activity receives an invalid input (`invalid_request`)
 * or returns an invalid result (`contract_violation`).
 */
export class ActivityContractError extends Error {
  readonly code: ActivityContractErrorCode;
  readonly nonRetryable = true as const;
  readonly activity: ActivityName;
  readonly details: readonly string[];

  constructor(code: ActivityContractErrorCode, activity: ActivityName, details: readonly string[]) {
    super(`${activity}: ${code}${details.length > 0 ? ` (${details.join("; ")})` : ""}`);
    this.name = "ActivityContractError";
    this.code = code;
    this.activity = activity;
    this.details = details;
  }
}

/** Function signature of a declared Temporal activity. */
export type ActivityHandler<N extends ActivityName> = AllActivities[N];

/** A single wrapped activity ready for registration. */
export interface ImplementedActivity<N extends ActivityName = ActivityName> {
  readonly name: N;
  readonly run: ActivityHandler<N>;
}

function redactResultError(detail: string): string {
  const colon = detail.indexOf(":");
  return colon > 0 ? detail.slice(0, colon) : "pair-check";
}

/**
 * Wraps an activity implementation for a declared activity name or reference:
 * validates the input against the declared input schema and cross-field rules, runs `fn`,
 * then validates the result against the declared output schema(s) and cross-field rules.
 */
export function implementActivity<N extends ActivityName>(
  decl: N | ActivityRef<N>,
  fn: ActivityHandler<N>,
): ImplementedActivity<N> {
  const name: N = typeof decl === "string" ? decl : decl.name;
  const validators = ACTIVITY_VALIDATORS[name];
  if (validators === undefined) {
    throw new ActivityContractError("invalid_request", name, [`unknown activity declaration "${name}"`]);
  }
  const invoke: (input: unknown) => Promise<unknown> = fn as (input: unknown) => Promise<unknown>;
  const run = (async (input: unknown): Promise<unknown> => {
    let plainInput: JsonValue;
    try {
      plainInput = plainJson(input);
    } catch (e) {
      throw new ActivityContractError("invalid_request", name, [e instanceof Error ? e.message : String(e)]);
    }
    const inputErrors = validators.validateInput(plainInput);
    if (inputErrors.length > 0) {
      throw new ActivityContractError("invalid_request", name, inputErrors);
    }
    const inputSnapshot = plainJson(plainInput);
    const result = await invoke(plainInput);
    let plainResult: JsonValue;
    try {
      plainResult = plainJson(result);
    } catch {
      throw new ActivityContractError("contract_violation", name, ["plain-json: /"]);
    }
    const outputErrors = validators.validateOutput(plainResult);
    if (outputErrors.length > 0) {
      throw new ActivityContractError("contract_violation", name, outputErrors);
    }
    // Both snapshots have passed the validators for this same activity name.
    const pairCheck = ACTIVITY_PAIR_CHECKS[name] as
      | ((input: JsonValue, output: JsonValue) => readonly string[])
      | undefined;
    if (pairCheck !== undefined) {
      const pairErrors = pairCheck(inputSnapshot, plainResult);
      if (pairErrors.length > 0) {
        throw new ActivityContractError("contract_violation", name, pairErrors.map(redactResultError));
      }
    }
    return plainResult;
  }) as ActivityHandler<N>;
  return { name, run };
}

/**
 * Builds an activities map keyed by declared activity name from wrapped implementations.
 * Refuses duplicate registrations at runtime and rejects unknown names at compile time.
 */
export function registerActivities<const T extends readonly ImplementedActivity[]>(
  implemented: T,
): { readonly [E in T[number] as E["name"]]: E["run"] } {
  const out: Record<string, unknown> = Object.create(null);
  for (const entry of implemented) {
    if (Object.hasOwn(out, entry.name)) {
      throw new Error(`duplicate activity registration for "${entry.name}"`);
    }
    out[entry.name] = entry.run;
  }
  return out as { readonly [E in T[number] as E["name"]]: E["run"] };
}
