// Typed activity wrapper and registration: validates input before running the handler and validates
// the result before returning. Does not import Temporal; platform-temporal maps ActivityContractError
// to a non-retryable ApplicationFailure.

import { ACTIVITY_VALIDATORS } from "../documents/activity-validators.ts";
import type { ActivityName, ActivityRef, AllActivities } from "../documents/temporal.ts";
import type { Fence, LogicalTurn } from "../generated/index.ts";
import { type JsonValue, plainJson } from "./canonical.ts";
import { checkGateVerdict } from "./rules-ship.ts";

function sameFence(a: Fence, b: Fence): boolean {
  return a.runId === b.runId && a.attemptId === b.attemptId && a.generation === b.generation;
}

function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId && a.logicalTurnSeq === b.logicalTurnSeq;
}

/** Cross-input/output checks that require both the validated input and the validated output. */
const ACTIVITY_PAIR_CHECKS: {
  readonly [N in ActivityName]?: (
    input: Parameters<AllActivities[N]>[0],
    output: Awaited<ReturnType<AllActivities[N]>>,
  ) => readonly string[];
} = {
  "effect.reconcile.v1": (input, output) =>
    input.operationId === output.operationId && input.stepId === output.stepId
      ? []
      : ["reconciled another operation or step"],
  "gate.planShip.v1": (input, output) => {
    const { scope } = output.proposal;
    return input.projectId === scope.projectId &&
      input.itemId === scope.itemId &&
      input.traversalId === scope.traversalId
      ? []
      : ["ship plan belongs to another traversal"];
  },
  "gate.recordAccepted.v1": (input, output) =>
    input.approvalId === output.integrityDecisionRef ? [] : ["revision belongs to another approval"],
  "pipeline.assessStage.v1": (input, output) => {
    if (output.variant !== "passed") return [];
    for (const key of ["projectId", "itemId", "stageId", "traversalId", "acceptedRevisionRef"] as const) {
      if (input[key] !== output.evidence[key]) return [`assessment changed ${key}`];
    }
    return [];
  },
  "pipeline.readOperationDecision.v1": (input, output) =>
    input.operationId === output.operationId ? [] : ["decision belongs to another operation"],
  "pipeline.recordTransition.v1": (input, output) => (input.itemId === output.itemId ? [] : ["recorded another item"]),
  "settings.recordItemExtension.v1": (input, output) => {
    for (const key of ["projectId", "itemId", "commandKey"] as const) {
      if (input[key] !== output[key]) return [`extension changed ${key}`];
    }
    return [];
  },
  "releases.applyMigration.v1": (input, output) => {
    for (const key of ["projectId", "itemId", "boundaryTraversalId", "nextStage"] as const) {
      if (input[key] !== output[key]) return [`migration changed ${key}`];
    }
    return [];
  },
  "gate.assess.v1": (input, output) => checkGateVerdict(input, output).map((v) => `${v.rule}: ${v.what}`),
  "checkIn.prepare.v1": (input, output) => {
    if (input.triggerId !== undefined && output.triggerId !== input.triggerId)
      return ["triggerId changed during preparation"];
    if (
      output.offer &&
      ["no_answer", "wait_cycle", "depth_exceeded", "forbidden_config_write"].includes(input.trigger)
    ) {
      return ["an immediate check-in cannot have a collection offer"];
    }
    return [];
  },
  "session.fenceAttempt.v1": (input, output) =>
    input.runId === output.runId && (input.variant !== "new_attempt" || input.attemptId === output.attemptId)
      ? []
      : ["fence belongs to another run or attempt"],
  "session.recordAssembly.v1": (input, output) => {
    if ("refused" in output) return [];
    for (const key of ["projectId", "assignmentId", "runId", "attemptId", "sessionId", "provider"] as const) {
      if (input[key] !== output[key]) return [`receipt changed ${key}`];
    }
    if (input.fence.generation !== output.generation) return ["receipt changed generation"];
    if (input.resumeFromDigest !== undefined && input.resumeFromDigest !== output.assemblyDigest)
      return ["native resume changed assemblyDigest"];
    return [];
  },
  "session.provision.v1": (input, output) => {
    if (output.variant !== "ready") return [];
    if (!sameFence(input, output.fence)) return ["provision changed fence"];
    return input.sessionId === output.sessionId ? [] : ["provision changed sessionId"];
  },
  "session.bindRunToken.v1": (input, output) => (sameFence(input.fence, output) ? [] : ["bound another fence"]),
  "session.reserveTurn.v1": (input, output) => {
    if (input.projectId !== output.projectId || input.assignmentId !== output.assignmentId)
      return ["reservation belongs to another assignment"];
    return input.adoption && !sameTurn(input.adoption.turn, output) ? ["adoption changed logicalTurn"] : [];
  },
  "session.runTurn.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn) || !sameFence(input.fence, output.fence))
      return ["result belongs to another turn or fence"];
    if (output.variant === "completed") {
      const presented = new Set(input.deliveryIds);
      if (output.consumedDeliveryIds.some((id) => !presented.has(id))) return ["consumed an unpresented delivery"];
    }
    return [];
  },
  "session.readJournal.v1": (input, output) => {
    if (input.projectId !== output.projectId || input.runId !== output.runId) return ["journal belongs to another run"];
    if (output.logicalTurn && !sameTurn(input.logicalTurn, output.logicalTurn)) return ["journal changed logicalTurn"];
    return output.variant === "found" && output.kind === "turn" && output.fence?.attemptId !== input.originalAttemptId
      ? ["journal belongs to another attempt"]
      : [];
  },
  "session.prepareCommit.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn) || !sameFence(input.fence, output.fence))
      return ["checkpoint belongs to another turn or fence"];
    if (input.batchId !== output.batchId) return ["checkpoint changed batchId"];
    return input.journalRef === output.journalRef && input.journalRef === output.outcomeRef
      ? []
      : ["checkpoint must name the sealed journal"];
  },
  "session.readTurn.v1": (input, output) =>
    sameTurn(input.logicalTurn, output.logicalTurn) && input.checkpointId === output.checkpointId
      ? []
      : ["observations belong to another checkpoint"],
  "session.abandonTurn.v1": (input, output) =>
    sameTurn(input.logicalTurn, output.logicalTurn) ? [] : ["abandoned another turn"],
  "session.pollQuota.v1": (input, output) =>
    input.provider === output.provider && input.providerAccountRef === output.providerAccountRef
      ? []
      : ["quota belongs to another provider account"],
  "messaging.redirect.v1": (input, output) =>
    input.deliveryId === output.deliveryId ? [] : ["redirect changed deliveryId"],
  "messaging.bindBatch.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn)) {
      return ["batch belongs to another logicalTurn"];
    }
    if (output.variant !== "empty" && input.objectiveRef !== undefined && input.objectiveRef !== output.objectiveRef) {
      return ["bound objectiveRef differs from the requested objective"];
    }
    return [];
  },
  "messaging.present.v1": (input, output) =>
    input.batchId === output.batchId ? [] : ["presentation names another batchId"],
  "messaging.publishOwner.v1": (input, output) =>
    output.variant === "posted" && input.messageId !== output.messageId ? ["posted another messageId"] : [],
  "messaging.resolveWait.v1": (input, output) => {
    if (output.askId !== input.questionMessageId) return ["askId must match questionMessageId"];
    if ("target" in output && output.target.variant === "agent") {
      const turn = output.target.spawnIntent?.requestIdentity.logicalTurn;
      if (turn && (turn.projectId !== input.projectId || turn.assignmentId !== input.assignmentId)) {
        return ["spawnIntent belongs to another project or assignment"];
      }
    }
    return [];
  },
  "releases.resolveRuntime.v1": (input, output) =>
    output.variant === "revocation_not_affecting" && input.trigger.variant !== "runtime_revoked"
      ? ["revocation_not_affecting requires a runtime_revoked trigger"]
      : [],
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
    } catch (e) {
      throw new ActivityContractError("contract_violation", name, [e instanceof Error ? e.message : String(e)]);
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
        throw new ActivityContractError("contract_violation", name, pairErrors);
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
