// Typed activity wrapper and registration: validates input before running the handler and validates
// the result before returning. Does not import Temporal; platform-temporal maps ActivityContractError
// to a non-retryable ApplicationFailure.

import { ACTIVITY_VALIDATORS } from "../documents/activity-validators.ts";
import type { ActivityName, ActivityRef, AllActivities } from "../documents/temporal.ts";
import type { ResolutionScope } from "../generated/types/releases/ResolutionScope.ts";
import type { RuntimeResolution } from "../generated/types/releases/RuntimeResolution.ts";
import type { SessionProbeRequest } from "../generated/types/session/SessionProbeRequest.ts";
import type { SessionProbeResult } from "../generated/types/session/SessionProbeResult.ts";
import type { GateAssessmentInput } from "../generated/types/ship/GateAssessmentInput.ts";
import type { GateVerdict } from "../generated/types/ship/GateVerdict.ts";
import { type JsonValue, plainJson } from "./canonical.ts";
import { checkSessionProbeResult } from "./rules-probe.ts";
import { checkGateVerdict } from "./rules-ship.ts";

/** Cross-input/output checks that require both the validated input and the validated output. */
const ACTIVITY_PAIR_CHECKS: Partial<
  Readonly<Record<ActivityName, (input: JsonValue, output: JsonValue) => readonly string[]>>
> = {
  "gate.assess.v1": (input, output) =>
    checkGateVerdict(input as unknown as GateAssessmentInput, output as unknown as GateVerdict).map(
      (v) => `${v.rule}: ${v.what}`,
    ),
  "releases.resolveRuntime.v1": (input, output) => {
    const scope = input as unknown as ResolutionScope;
    const result = output as unknown as RuntimeResolution;
    return result.variant === "revocation_not_affecting" && scope.trigger.variant !== "runtime_revoked"
      ? ["revocation_not_affecting requires a runtime_revoked trigger"]
      : [];
  },
  "session.probe.v1": (input, output) =>
    checkSessionProbeResult(input as unknown as SessionProbeRequest, output as unknown as SessionProbeResult).map(
      (v) => `${v.rule}: ${v.what}`,
    ),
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
    const pairCheck = ACTIVITY_PAIR_CHECKS[name];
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
