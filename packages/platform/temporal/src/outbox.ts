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
  WorkflowExecutionAlreadyStartedError,
  WorkflowUpdateFailedError,
} from "@temporalio/client";
import type { ProjectTemporalClient, UpdateOutcome } from "./client.ts";
import { checkIntake, DispatchContractError, type DispatchIntent, dispatchSink } from "./dispatch.ts";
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

const invalid = "invalid_dispatch_contract";
function disposition(answer: UpdateOutcome) {
  if (answer.state === "uncertain") return answer.state;
  return validateOwnerCommandDisposition(answer.result) ? answer.result : invalid;
}
function refused(error: unknown) {
  if (error instanceof DispatchContractError || error instanceof RouteMismatchError) return error.code;
  // Signal-with-start with a stable request ID uses the raw service, which returns ALREADY_EXISTS.
  if (
    error instanceof WorkflowExecutionAlreadyStartedError ||
    (error instanceof Error && "code" in error && error.code === 6)
  )
    return "duplicate" as const;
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
  throw error;
}

/** Binds one project's immutable outbox inputs to the checked dispatch sink. */
export function outboxSink(client: ProjectTemporalClient) {
  const sink = dispatchSink(() => client);
  return {
    async check(row: StoredDispatch) {
      try {
        const intent = decode(client, row);
        const { route } = intent;
        const kind = intent.kind === "signalWithStart" ? "signal" : intent.kind;
        if (intent.kind === "update") {
          verifyContract("update", intent.update, client.projectId, route.workflowId, intent.payload);
        } else {
          if (intent.kind === "signalWithStart") checkIntake(intent);
          if (intent.kind !== "signal")
            verifyContract("start", intent.workflow, client.projectId, route.workflowId, intent.input);
          if (intent.kind !== "start")
            verifyContract("signal", intent.signal, client.projectId, route.workflowId, intent.payload);
        }
        const prior = await client.lookup(route, row.id, kind, row.dedupeKey);
        if (typeof prior === "object") return disposition(prior);
        if (prior !== "closed") return prior;
        if (kind === "update")
          return {
            variant: "declined",
            decline: { code: "unroutable", recovery: { variant: "none" } },
          } satisfies OwnerCommandDisposition;
        return "target_rejected" as const;
      } catch (error) {
        return refused(error);
      }
    },
    async dispatch(row: StoredDispatch) {
      try {
        const intent = decode(client, row);
        const sent = await sink.dispatch(intent, row.id);
        return sent.kind === "update" ? disposition(sent.outcome) : ("delivered" as const);
      } catch (error) {
        return refused(error);
      }
    },
  };
}
