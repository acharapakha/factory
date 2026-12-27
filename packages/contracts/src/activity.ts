// Typed activity wrapper and registration: validates input before running the handler and validates
// the result before returning. Does not import Temporal; platform-temporal maps ActivityContractError
// to a non-retryable ApplicationFailure.

import { ACTIVITY_VALIDATORS } from "../documents/activity-validators.ts";
import type { ActivityName, ActivityRef, AllActivities } from "../documents/temporal.ts";
import type { Fence, LogicalTurn } from "../generated/index.ts";
import { type JsonValue, plainJson } from "./canonical.ts";
import { checkSessionProbeResult } from "./rules-probe.ts";
import { checkGateVerdict } from "./rules-ship.ts";

function sameFence(a: Fence, b: Fence): boolean {
  return a.runId === b.runId && a.attemptId === b.attemptId && a.generation === b.generation;
}

function sameTurn(a: LogicalTurn, b: LogicalTurn): boolean {
  return a.projectId === b.projectId && a.assignmentId === b.assignmentId && a.logicalTurnSeq === b.logicalTurnSeq;
}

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
  "effect.reconcile.v1": (input, output) =>
    input.operationId === output.operationId && input.stepId === output.stepId
      ? []
      : ["operationId or stepId: reconciled another"],
  "gate.planShip.v1": (input, output) => {
    const { scope } = output.proposal;
    return input.projectId === scope.projectId &&
      input.itemId === scope.itemId &&
      input.traversalId === scope.traversalId
      ? []
      : ["scope: the ship plan belongs to another traversal"];
  },
  "gate.recordAccepted.v1": (input, output) =>
    input.approvalId === output.integrityDecisionRef
      ? []
      : ["integrityDecisionRef: the revision belongs to another approval"],
  "pipeline.assessStage.v1": (input, output) => {
    if (output.variant !== "passed") return [];
    for (const key of ["projectId", "itemId", "stageId", "traversalId", "acceptedRevisionRef"] as const) {
      if (input[key] !== output.evidence[key]) return [`${key}: the assessment changed it`];
    }
    return [];
  },
  "pipeline.readOperationDecision.v1": (input, output) =>
    input.operationId === output.operationId ? [] : ["operationId: the decision belongs to another"],
  "pipeline.recordTransition.v1": (input, output) =>
    input.itemId === output.itemId ? [] : ["itemId: recorded another"],
  "settings.recordItemExtension.v1": (input, output) => {
    for (const key of ["projectId", "itemId", "commandKey"] as const) {
      if (input[key] !== output[key]) return [`${key}: the extension changed it`];
    }
    return [];
  },
  "releases.applyMigration.v1": (input, output) => {
    for (const key of ["projectId", "itemId", "boundaryTraversalId", "nextStage"] as const) {
      if (input[key] !== output[key]) return [`${key}: the migration changed it`];
    }
    return [];
  },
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
  "session.fenceAttempt.v1": (input, output) =>
    input.runId === output.runId && (input.variant !== "new_attempt" || input.attemptId === output.attemptId)
      ? []
      : ["fence: belongs to another run or attempt"],
  "session.recordAssembly.v1": (input, output) => {
    if ("refused" in output) return [];
    for (const key of ["projectId", "assignmentId", "sessionId", "provider"] as const) {
      if (input[key] !== output[key]) return [`${key}: the receipt changed it`];
    }
    if (!sameFence(input.fence, output)) return ["fence: the receipt changed it"];
    if (input.resumeFromDigest !== undefined && input.resumeFromDigest !== output.assemblyDigest)
      return ["assemblyDigest: a native resume changed it"];
    return [];
  },
  "session.provision.v1": (input, output) => {
    if (output.variant !== "ready") return [];
    if (!sameFence(input, output.fence)) return ["fence: provisioning changed it"];
    return input.sessionId === output.sessionId ? [] : ["sessionId: provisioning changed it"];
  },
  "session.bindRunToken.v1": (input, output) => (sameFence(input.fence, output) ? [] : ["fence: bound another"]),
  "session.reserveTurn.v1": (input, output) => {
    if (input.projectId !== output.projectId || input.assignmentId !== output.assignmentId)
      return ["assignmentId: the reservation belongs to another"];
    return input.adoption && !sameTurn(input.adoption.turn, output) ? ["logicalTurn: the adoption changed it"] : [];
  },
  "session.meterTurn.v1": (input, output) =>
    sameTurn(input.logicalTurn, output.logicalTurn) && sameFence(input.fence, output.fence)
      ? []
      : ["logicalTurn or fence: the spending decision belongs to another attempt"],
  "session.runTurn.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn) || !sameFence(input.fence, output.fence))
      return ["logicalTurn or fence: the result belongs to another"];
    if (output.variant === "completed") {
      const presented = new Set(input.deliveryIds);
      if (output.consumedDeliveryIds.some((id) => !presented.has(id)))
        return ["consumedDeliveryIds: a delivery was not presented"];
    }
    return [];
  },
  "session.readJournal.v1": (input, output) => {
    if (input.projectId !== output.projectId || input.runId !== output.runId)
      return ["runId: the journal belongs to another"];
    if (!sameTurn(input.logicalTurn, output.logicalTurn)) return ["logicalTurn: the journal changed it"];
    return output.variant === "found" && output.fence.attemptId !== input.originalAttemptId
      ? ["attemptId: the journal belongs to another"]
      : [];
  },
  "session.prepareCommit.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn) || !sameFence(input.fence, output.fence))
      return ["logicalTurn or fence: the checkpoint belongs to another"];
    if (input.batchId !== output.batchId) return ["batchId: the checkpoint changed it"];
    return input.journalRef === output.journalRef && input.journalRef === output.outcomeRef
      ? []
      : ["journalRef: the checkpoint must name the sealed journal"];
  },
  "session.readTurn.v1": (input, output) =>
    sameTurn(input.logicalTurn, output.logicalTurn) && input.checkpointId === output.checkpointId
      ? []
      : ["checkpointId: the observations belong to another"],
  "session.abandonTurn.v1": (input, output) =>
    sameTurn(input.logicalTurn, output.logicalTurn) ? [] : ["logicalTurn: abandoned another"],
  "scheduling.chooseProfile.v1": (input, output) => {
    if (output.variant !== "selected") return [];
    if (input.profileId !== undefined && (input.profileId !== output.profileId || input.provider !== output.provider))
      return ["profileId: changed the requested profile or provider"];
    if (
      input.workerStatus &&
      !input.workerStatus.profiles.some(
        (p) =>
          p.variant === "ready" &&
          p.profileId === output.profileId &&
          p.provider === output.provider &&
          p.providerAccountRef === output.providerAccountRef,
      )
    )
      return ["workerStatus: the selected profile and account were not ready"];
    return [];
  },
  "session.workerStatus.v1": (input, output) =>
    input.projectId === output.projectId && input.hostId === output.hostId
      ? []
      : ["hostId: status belongs to another host or project"],
  "session.pollQuota.v1": (input, output) =>
    input.provider === output.provider && input.providerAccountRef === output.providerAccountRef
      ? []
      : ["providerAccountRef: the quota belongs to another"],
  "messaging.redirect.v1": (input, output) =>
    input.deliveryId === output.deliveryId ? [] : ["deliveryId: the redirect changed it"],
  "messaging.bindBatch.v1": (input, output) => {
    if (!sameTurn(input.logicalTurn, output.logicalTurn)) {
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
export type ActivityContractErrorCode =
  "invalid_request" | "contract_violation" | "UNVERIFIED_CLOSING_EVIDENCE" | "IDEMPOTENCY_CONFLICT";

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
