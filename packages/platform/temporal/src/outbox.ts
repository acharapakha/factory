import {
  type OwnerCommandDisposition,
  type RegisteredSchemaId,
  validateOwnerCommand,
  validateOwnerCommandDisposition,
  validateProblemCode,
} from "@acharapakha/factory-contracts";
import type { SignalName } from "@acharapakha/factory-contracts/temporal";
import {
  ApplicationFailure,
  ServiceError,
  WorkflowExecutionAlreadyStartedError,
  WorkflowUpdateFailedError,
} from "@temporalio/client";
import {
  type DeliveryLimit,
  missingTarget,
  type ProjectTemporalClient,
  type UpdateOutcome,
  type WorkflowPosition,
} from "./client.ts";
import { checkIntake, DispatchContractError, type DispatchIntent, dispatchSink } from "./dispatch.ts";
import { recoveryOf } from "./item-start.ts";
import { contractPlaces, verifyContract } from "./places.ts";
import { buildRoute, RouteMismatchError } from "./routes.ts";

// Only declarations that allow a dispatcher and have a routable receiver.
const signals: ReadonlyMap<string, SignalName> = new Map<RegisteredSchemaId, SignalName>([
  ["urn:factory:human-desk:HumanReportRef:1", "humanDesk.reportReceived.v1"],
  ["urn:factory:human-desk:HumanStepCancelledSignal:1", "humanDesk.stepCancelled.v1"],
  ["urn:factory:pipeline:PipelineApprovalResolved:1", "pipeline.approvalResolved.v1"],
  ["urn:factory:pipeline:CheckInAnsweredSignal:1", "pipeline.checkInAnswered.v1"],
  ["urn:factory:check-in:CheckInOccurrence:1", "pipeline.checkInDue.v1"],
  ["urn:factory:human-desk:HumanStepClosedSignal:1", "pipeline.humanStepClosed.v1"],
  ["urn:factory:human-desk:HumanStepRequestedSignal:1", "pipeline.humanStepRequested.v1"],
  ["urn:factory:pipeline:DirectionReceived:1", "pipeline.directionReceived.v1"],
  ["urn:factory:pipeline:BoundIntakeSignal:1", "pipeline.intakeReceived.v1"],
  ["urn:factory:resources:LeaseDeniedSignal:1", "pipeline.leaseDenied.v1"],
  ["urn:factory:resources:LeaseGrantedSignal:1", "pipeline.leaseGranted.v1"],
  ["urn:factory:pipeline:LinkedOutcomeSignal:1", "pipeline.linkedOutcome.v1"],
  ["urn:factory:pipeline:MigrationRequiredSignal:1", "pipeline.migrationRequired.v1"],
  ["urn:factory:releases:ReleaseRevoked:1", "pipeline.runtimeRevoked.v1"],
  ["urn:factory:check-in:ValidatorRequestedSignal:1", "pipeline.validatorRequested.v1"],
  ["urn:factory:session:SessionApprovalResolved:1", "session.approvalResolved.v1"],
  ["urn:factory:session:MailboxWakeup:1", "session.mailboxReady.v1"],
]);

interface StoredDispatch {
  readonly id: string;
  readonly target: string;
  readonly contract: string;
  readonly payload: unknown;
  readonly preconditions: unknown;
  readonly dedupeKey: string;
}

function decode(client: ProjectTemporalClient, row: StoredDispatch): DispatchIntent {
  const { target, contract, payload, preconditions, dedupeKey } = row;
  const { projectId } = client;
  const item = () => buildRoute({ kind: "work_item", projectId, itemId: target });
  const bad = () => new DispatchContractError(contract, ["invalid outbox binding"]);
  if (contract === "urn:factory:pipeline:OwnerCommand:1") {
    if (!validateOwnerCommand(payload) || payload.commandKey !== dedupeKey) throw bad();
    return { kind: "update", route: item(), update: "pipeline.ownerCommand.v1", payload };
  }
  if (contract === "urn:factory:session:RunStart:1")
    return {
      kind: "start",
      route: buildRoute({ kind: "run", projectId, runId: target }),
      workflow: "session.RunWorkflow.v1",
      input: payload,
    };
  if (contract === "urn:factory:human-desk:HumanStepStart:1")
    return {
      kind: "start",
      route: buildRoute({ kind: "human_step", projectId, stepId: target }),
      workflow: "humanDesk.HumanStepWorkflow.v1",
      input: payload,
    };

  let signal = signals.get(contract);
  if (contract === "urn:factory:settings:SettingsSnapshotActivatedEvent:1") {
    if (
      typeof preconditions !== "object" ||
      !preconditions ||
      !("signal" in preconditions) ||
      (preconditions.signal !== "pipeline.snapshotActivated.v1" &&
        preconditions.signal !== "session.snapshotActivated.v1")
    )
      throw bad();
    signal = preconditions.signal;
  }
  if (!signal) throw bad();
  if (signal === "pipeline.intakeReceived.v1") {
    if (!preconditions || typeof preconditions !== "object" || !("start" in preconditions)) throw bad();
    return {
      kind: "signalWithStart",
      route: item(),
      workflow: "WorkItemWorkflow",
      input: preconditions.start,
      signal,
      payload,
    };
  }
  const [kind] = contractPlaces("signal", signal).workflows;
  switch (kind) {
    case "work_item":
      return { kind: "signal", signal, route: item(), payload };
    case "human_step":
      return { kind: "signal", signal, route: buildRoute({ kind, projectId, stepId: target }), payload };
    case "run":
      return { kind: "signal", signal, route: buildRoute({ kind, projectId, runId: target }), payload };
    default:
      throw bad();
  }
}

type LostTarget =
  | { readonly kind: "work_item"; readonly itemId: string }
  | { readonly kind: "human_step"; readonly stepId: string }
  | { readonly kind: "run"; readonly runId: string };
const RUN = "run/";
const runsOf = (started: readonly string[]) =>
  started.filter((id) => id.startsWith(RUN)).map((id) => id.slice(RUN.length));

const invalid = "invalid_dispatch_contract";
function disposition(answer: UpdateOutcome) {
  if (answer.state === "uncertain") return answer.state;
  return validateOwnerCommandDisposition(answer.result) ? answer.result : invalid;
}
function grpcCode(error: unknown) {
  const cause = error instanceof ServiceError ? error.cause : error;
  return cause instanceof Error && "code" in cause ? cause.code : undefined;
}

function refused(error: unknown, namespace: string) {
  if (error instanceof DispatchContractError || error instanceof RouteMismatchError) return error.code;
  if (
    error instanceof WorkflowUpdateFailedError &&
    error.cause instanceof ApplicationFailure &&
    validateProblemCode(error.cause.type)
  ) {
    return {
      variant: "declined",
      decline: { code: error.cause.type, recovery: { variant: "none" } },
    } satisfies OwnerCommandDisposition;
  }
  // The target is closed or missing. The server says the same of both.
  const missing = missingTarget(error, namespace);
  if (missing === "execution") return "target_not_found" as const;
  if (error instanceof WorkflowUpdateFailedError || missing) return "target_rejected" as const;
  switch (grpcCode(error)) {
    case 3: // INVALID_ARGUMENT
    case 7: // PERMISSION_DENIED
    case 9: // FAILED_PRECONDITION
    case 12: // UNIMPLEMENTED
    case 16: // UNAUTHENTICATED
      return "target_rejected" as const;
  }
  throw error;
}

/** Binds one project's immutable outbox inputs to the checked dispatch sink. */
export function outboxSink(client: ProjectTemporalClient) {
  const sink = dispatchSink(() => client);
  const { projectId } = client;
  return {
    /** Whether the workflow of an item or a run can still work, and which runs a closed item started. */
    async inspect(target: LostTarget, limit?: DeliveryLimit) {
      const found = await client.inspect(buildRoute({ ...target, projectId }), limit);
      if (found.state !== "closed") return { state: found.state };
      // A child without a database record is known only through its item's history.
      const runs = runsOf(found.started);
      if (target.kind === "work_item" && found.missingPredecessor) return { state: "incomplete" as const, runs };
      return { state: found.state, runs, ...(found.execution && { execution: found.execution }) };
    },
    /** What an open item's workflow answers to the query. Null when it isn't open. */
    ask: (itemId: string, query: string, limit?: DeliveryLimit) =>
      client.query(buildRoute({ kind: "work_item", projectId, itemId }), query, limit),
    /** Where an open item's workflow stands. Null when it isn't open or has something under way. */
    position: (itemId: string, limit?: DeliveryLimit) =>
      client.position(buildRoute({ kind: "work_item", projectId, itemId }), limit),
    /**
     * Ends an item's workflow that waits in vain for `closedRuns`, unless it has moved since. Temporal may still list
     * those runs as pending. `confirm` gets all the runs that it started.
     */
    endWait: (
      itemId: string,
      position: WorkflowPosition,
      closedRuns: readonly string[],
      confirm: (runIds: readonly string[]) => Promise<boolean>,
      limit?: DeliveryLimit,
    ) =>
      client.endAt(
        buildRoute({ kind: "work_item", projectId, itemId }),
        position,
        "Waits in vain",
        closedRuns.map((runId) => `${RUN}${runId}`),
        (started) => confirm(runsOf(started)),
        limit,
      ),
    async check(row: StoredDispatch, limit?: DeliveryLimit) {
      try {
        const intent = decode(client, row);
        const { route } = intent;
        let kind: Parameters<typeof client.lookup>[2] = intent.kind === "signalWithStart" ? "signal" : intent.kind;
        if (intent.kind === "update") {
          verifyContract("update", intent.update, client.projectId, route.workflowId, intent.payload);
          const { payload } = intent;
          if (validateOwnerCommand(payload) && payload.variant === "cancel" && !payload.runId) kind = "cancelItem";
        } else {
          if (intent.kind === "signalWithStart") checkIntake(intent);
          if (intent.kind !== "signal")
            verifyContract("start", intent.workflow, client.projectId, route.workflowId, intent.input);
          if (intent.kind !== "start")
            verifyContract("signal", intent.signal, client.projectId, route.workflowId, intent.payload);
        }
        const prior = await client.lookup(route, row.id, kind, row.dedupeKey, limit);
        if (typeof prior === "object") return disposition(prior);
        const recovery = intent.kind === "signalWithStart" && recoveryOf(intent.input);
        if (recovery && prior !== "duplicate" && row.dedupeKey === `recover-${recovery}`)
          return prior === "closed" ? ("absent" as const) : ("uncertain" as const);
        if (prior !== "closed") return prior;
        return intent.kind === "update" ? ("target_not_found" as const) : ("target_rejected" as const);
      } catch (error) {
        // An unavailable predecessor cannot prove delivery or refusal.
        if (grpcCode(error) === 5) throw error;
        return refused(error, client.namespace);
      }
    },
    async dispatch(row: StoredDispatch, limit?: DeliveryLimit) {
      let intent: DispatchIntent | undefined;
      try {
        intent = decode(client, row);
        const sent = await sink.dispatch(intent, row.id, limit);
        return sent.kind === "update" ? disposition(sent.outcome) : ("delivered" as const);
      } catch (error) {
        if (error instanceof WorkflowExecutionAlreadyStartedError || grpcCode(error) === 6) {
          if (intent?.kind === "start") return "duplicate" as const;
          if (intent?.kind === "signalWithStart") {
            // ALREADY_EXISTS only proves a prior start. Require the exact signal identity.
            const prior = await client.lookup(intent.route, row.id, "signal", undefined, limit);
            return prior === "duplicate" ? prior : ("target_rejected" as const);
          }
        }
        return refused(error, client.namespace);
      }
    },
  };
}
