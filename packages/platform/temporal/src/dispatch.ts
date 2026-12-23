import {
  type BoundIntakeSignal,
  checkSignal,
  type ProjectId,
  type RegisteredSchemaId,
  SignalContractError,
  validateContract,
} from "@acharapakha/factory-contracts";
import {
  type ChildName,
  type SignalName,
  signalNames,
  type UpdateName,
  updateNames,
} from "@acharapakha/factory-contracts/temporal";
import {
  type DeliveryLimit,
  type ProjectTemporalClient,
  type StartedWorkflow,
  snapshot,
  type UpdateOutcome,
} from "./client.ts";
import { validItemStart } from "./item-start.ts";
import { verifyRoute, type WorkflowRoute } from "./routes.ts";

/** Raised when a dispatch intent names an undeclared contract or carries an invalid stored input. */
export class DispatchContractError extends Error {
  readonly code = "invalid_dispatch_contract" as const;
  readonly nonRetryable = true as const;
  readonly contract: string;
  readonly details: readonly string[];

  constructor(contract: string, details: readonly string[]) {
    super(`${contract}: invalid_dispatch_contract (${details.join("; ")})`);
    this.name = "DispatchContractError";
    this.contract = contract;
    this.details = details;
  }
}

const DECLARED_SIGNALS: ReadonlySet<string> = new Set(signalNames);
const DECLARED_UPDATES: ReadonlyMap<UpdateName, RegisteredSchemaId> = new Map<UpdateName, RegisteredSchemaId>([
  ["pipeline.ownerCommand.v1", "urn:factory:pipeline:OwnerCommand:1"],
]);
const DECLARED_STARTABLE_WORKFLOWS: ReadonlyMap<ChildName, RegisteredSchemaId> = new Map<ChildName, RegisteredSchemaId>(
  [
    ["session.RunWorkflow.v1", "urn:factory:session:RunStart:1"],
    ["humanDesk.HumanStepWorkflow.v1", "urn:factory:human-desk:HumanStepStart:1"],
  ],
);

/** A stored outbox intent targeting a declared Temporal contract. */
export type DispatchIntent =
  | {
      readonly kind: "signalWithStart";
      readonly route: WorkflowRoute;
      readonly workflow: "WorkItemWorkflow";
      readonly input: unknown;
      readonly signal: "pipeline.intakeReceived.v1";
      readonly payload: unknown;
    }
  | {
      readonly kind: "signal";
      readonly route: WorkflowRoute;
      readonly signal: SignalName;
      readonly payload: unknown;
    }
  | {
      readonly kind: "update";
      readonly route: WorkflowRoute;
      readonly update: UpdateName;
      readonly payload: unknown;
    }
  | {
      readonly kind: "start";
      readonly route: WorkflowRoute;
      readonly workflow: ChildName;
      readonly input: unknown;
    };

export type DispatchResult =
  | { readonly kind: "signal" }
  | { readonly kind: "update"; readonly outcome: UpdateOutcome }
  | { readonly kind: "start"; readonly started: StartedWorkflow };

export interface DispatchSink {
  dispatch(intent: DispatchIntent, deliveryId?: string, limit?: DeliveryLimit): Promise<DispatchResult>;
}

/**
 * Creates a typed dispatch sink that accepts only declared Temporal contracts and validates the
 * stored input against the contract schema and cross-field rules. The project's client then checks
 * the receiver and the IDs. Wrong or undeclared inputs are never sent.
 */
export function dispatchSink(resolveClient: (projectId: ProjectId) => ProjectTemporalClient): DispatchSink {
  return {
    async dispatch(stored: DispatchIntent, deliveryId?: string, limit?: DeliveryLimit): Promise<DispatchResult> {
      // One copy is validated, checked and sent. Its fields are data until the checks below have passed.
      const intent = snapshot(stored) as DispatchIntent;
      verifyRoute(intent?.route);
      const client = resolveClient(intent.route.projectId);

      switch (intent.kind) {
        case "signalWithStart": {
          const payload = checkIntake(intent);
          const started = await client.signalWithStart(
            intent.route,
            intent.workflow,
            intent.input,
            intent.signal,
            payload,
            deliveryId,
            limit,
          );
          return { kind: "start", started };
        }
        case "signal": {
          if (!DECLARED_SIGNALS.has(intent.signal)) {
            throw new DispatchContractError(String(intent.signal), [`undeclared signal "${String(intent.signal)}"`]);
          }
          let normalized: unknown;
          try {
            normalized = checkSignal(intent.signal, intent.payload);
          } catch (error) {
            const details =
              error instanceof SignalContractError
                ? error.details
                : [error instanceof Error ? error.message : String(error)];
            throw new DispatchContractError(intent.signal, details);
          }
          await client.signal(intent.route, intent.signal, normalized, deliveryId, limit);
          return { kind: "signal" };
        }

        case "update": {
          if (!updateNames.includes(intent.update)) {
            throw new DispatchContractError(String(intent.update), [`undeclared update "${String(intent.update)}"`]);
          }
          const schemaId = DECLARED_UPDATES.get(intent.update);
          if (schemaId === undefined) {
            throw new DispatchContractError(intent.update, ["missing input schema declaration"]);
          }
          const checked = validateContract(schemaId, intent.payload);
          if (!checked.ok) {
            const details = [...checked.schemaErrors, ...checked.violations.map((v) => `${v.rule}: ${v.what}`)];
            throw new DispatchContractError(intent.update, details);
          }
          const outcome = await client.update(intent.route, intent.update, intent.payload, limit);
          return { kind: "update", outcome };
        }

        case "start": {
          const schemaId = DECLARED_STARTABLE_WORKFLOWS.get(intent.workflow);
          if (schemaId === undefined) {
            throw new DispatchContractError(String(intent.workflow), [
              `undeclared or unvalidated workflow "${String(intent.workflow)}"`,
            ]);
          }
          const checked = validateContract(schemaId, intent.input);
          if (!checked.ok) {
            const details = [...checked.schemaErrors, ...checked.violations.map((v) => `${v.rule}: ${v.what}`)];
            throw new DispatchContractError(intent.workflow, details);
          }
          const started = await client.start(intent.route, intent.workflow, intent.input, limit);
          return { kind: "start", started };
        }

        default: {
          // Stored intents are data: a kind this build doesn't know must not pass as sent.
          const kind = String(Reflect.get(intent, "kind"));
          throw new DispatchContractError(kind, [`unknown intent kind "${kind}"`]);
        }
      }
    },
  };
}

export function checkIntake(intent: Extract<DispatchIntent, { kind: "signalWithStart" }>) {
  if (intent.workflow !== "WorkItemWorkflow" || intent.signal !== "pipeline.intakeReceived.v1")
    throw new DispatchContractError("WorkItemWorkflow", ["invalid intake operation"]);
  let payload: BoundIntakeSignal;
  try {
    payload = checkSignal(intent.signal, intent.payload, { projectId: intent.route.projectId });
  } catch {
    throw new DispatchContractError(intent.signal, ["invalid intake signal"]);
  }
  if (!validItemStart(intent.input, payload)) throw new DispatchContractError(intent.workflow, ["invalid item start"]);

  return payload;
}
