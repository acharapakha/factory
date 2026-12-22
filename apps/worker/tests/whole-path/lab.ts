// One item through the real workflows: the worker's own workflow bundle, the workers and client of production, and
// the table's activities, on Temporal's time-skipping server.

import assert from "node:assert/strict";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import {
  ActivityContractError,
  type ImplementedActivity,
  implementActivity,
  type PipelineApprovalResolved,
  validateAssignmentId,
  validateItemId,
  validateProjectId,
  type WorkDefinition,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ItemId, ProjectId } from "@acharapakha/factory-contracts/kernel";
import { activities, activityNames } from "@acharapakha/factory-contracts/temporal";
import type { ShipOperation, WorkItemResult, WorkItemStart } from "@acharapakha/factory-features/pipeline/workflows";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  dispatchSink,
  type ProjectTemporalClient,
  type StartedWorkflow,
} from "@acharapakha/factory-platform/temporal";
import { TestWorkflowEnvironment, TimeSkippingWorkflowClient } from "@temporalio/testing";
import { AT } from "./item-stand-ins.ts";
import { HOST, PROFILE, PROVIDER } from "./run-stand-ins.ts";
import type { Line } from "./table.ts";
import { type ApprovalRow, World } from "./world.ts";

function checked<T extends string>(id: string, valid: (value: unknown) => value is T): T {
  assert.ok(valid(id), `${id} is not a valid ID`);
  return id;
}

/** Longer than any step here takes. A workflow that waits for ever then fails its test instead of the whole job. */
const LIMIT_MS = 20_000;

/** implement → ship → delivered. No outputs, checkpoints or predicates: the item workflow records none. */
const WORK_TYPE: WorkDefinition = {
  schemaVersion: 1,
  typeId: "ticket",
  version: "1.0.0",
  initialStage: "implement",
  stages: [{ stageId: "implement" }, { stageId: "ship" }],
  edges: [
    { edgeId: "to-ship", from: "implement", onOutcome: "passed", to: { variant: "stage", stageId: "ship" } },
    { edgeId: "done", from: "ship", onOutcome: "passed", to: { variant: "terminate", outcomeId: "delivered" } },
  ],
  requiredOutputs: [],
  humanCheckpoints: [],
  permittedEffectClasses: ["merge"],
  completionPredicates: [],
  terminationOutcomes: [{ outcomeId: "delivered", successful: true }],
  linkedAdmissionRules: [],
  limits: { maxTransitions: 10 },
  lineageRules: { maximumDepth: 3 },
};

function shipOperation(itemId: string): ShipOperation {
  const step = (stepId: string, dependsOn: string[]): ShipOperation["steps"][number] => ({
    stepId,
    dependsOn,
    targetRef: `target-${stepId}`,
    expectedTargetState: `${stepId}-done`,
    inputDigest: digest({ itemId, stepId }),
    destination: {
      effectClass: stepId,
      connectorInstanceId: "vcs-1",
      targetRef: `target-${stepId}`,
      audience: "repository",
      reach: "outside",
      shipping: true,
      triggersExecutor: "unknown",
      factsRevision: "facts-1",
      checkedAt: AT,
    },
    probeContract: "probe-1",
    actionContract: "action-1",
    completionContract: "completion-1",
  });
  return {
    operationKey: `ship-${itemId}`,
    effectClass: "merge",
    inputDigest: digest({ ship: itemId }),
    onPartial: "complete_forward",
    steps: [step("push", []), step("pull_request", ["push"]), step("merge", ["pull_request"])],
    mergeStepId: "merge",
  };
}

const itemStart = (projectId: ProjectId, itemId: ItemId): WorkItemStart => ({
  kind: "start",
  projectId,
  itemId,
  correlationId: `corr-${itemId}`,
  workDefinition: WORK_TYPE,
  stagePlans: {
    implement: {
      gates: [],
      tasks: [
        {
          taskId: checked(`task-${itemId}`, validateAssignmentId),
          provider: PROVIDER,
          profileId: PROFILE,
          roleMode: "default",
        },
      ],
    },
    ship: { gates: ["ship_gate"], tasks: [], ship: shipOperation(itemId) },
  },
  intake: { projectId, sourceConnectorId: "tickets-1", sourceObjectId: `ticket-${itemId}` },
  lineageDepth: 0,
  riskRef: "risk-1",
  typeConfidence: { value: 1, threshold: 0.5 },
  waiters: [],
  observeWindowMs: 60 * 60 * 1000,
  historySoftLimit: 10_000,
});

/** Notes each call and each broken contract in the world: a workflow may handle the failure and hide it. */
function watched({ name, run }: ImplementedActivity, world: World): ImplementedActivity {
  const apply = async (target: typeof run, self: unknown, input: unknown[]): Promise<unknown> => {
    world.calls.push(name);
    try {
      return await Reflect.apply(target, self, input);
    } catch (error) {
      if (error instanceof ActivityContractError) world.problems.push(error.message);
      throw error;
    }
  };
  return { name, run: new Proxy(run, { apply }) };
}

/** The table's activities, and a refusal for every declared one it does not name. */
function bindTable(table: readonly Line[], world: World): ImplementedActivity[] {
  const named = new Map(table.map((line) => [line.name, line]));
  assert.equal(named.size, table.length, "the table names an activity twice");
  return activityNames.map((name) => {
    const unnamed = () => implementActivity(name, async () => world.refuse(`${name} was called, but has no line`));
    return watched(named.get(name)?.bind(world) ?? unnamed(), world);
  });
}

export class Lab {
  readonly #env: TestWorkflowEnvironment;
  readonly #bundle: Awaited<ReturnType<typeof bundleWorkflows>>;
  #count = 0;

  private constructor(env: TestWorkflowEnvironment, bundle: Awaited<ReturnType<typeof bundleWorkflows>>) {
    this.#env = env;
    this.#bundle = bundle;
  }

  static async open(): Promise<Lab> {
    const bundle = await bundleWorkflows(fileURLToPath(new URL("../../src/bindings/workflows.ts", import.meta.url)));
    return new Lab(await TestWorkflowEnvironment.createTimeSkipping(), bundle);
  }

  close(): Promise<void> {
    return this.#env.teardown();
  }

  /** Runs `script` with one new ticket, while the workers of the project's control and host queues run. */
  async ticket(table: readonly Line[], script: (ticket: Ticket) => Promise<void>): Promise<void> {
    this.#count += 1;
    // A project of its own, so a workflow that a failed test leaves behind can't call into the next one's world.
    const id = `11111111-aaaa-4111-8111-${String(this.#count).padStart(12, "0")}`;
    const projectId = checked(id, validateProjectId);
    const world = new World(projectId);
    const bound = bindTable(table, world);
    const on = (role: "control" | "host") => bound.filter(({ name }) => activities[name].execution === role);
    const workers = await createWorkers({
      connection: this.#env.nativeConnection,
      registrations: [
        { role: "control", projectId, workflowBundle: this.#bundle, activities: on("control") },
        { role: "host", projectId, hostId: HOST, activities: on("host") },
      ],
    });
    const running = workers.run();
    try {
      await script(new Ticket(this.#env, world, checked(`item-${this.#count}`, validateItemId)));
    } finally {
      workers.shutdown();
      await running;
    }
  }
}

export class Ticket {
  readonly world: World;
  readonly itemId: ItemId;
  readonly #client: ProjectTemporalClient;
  readonly #skipping: TimeSkippingWorkflowClient;

  constructor(env: TestWorkflowEnvironment, world: World, itemId: ItemId) {
    this.world = world;
    this.itemId = itemId;
    this.#client = clientFor(env.connection, world.projectId);
    this.#skipping = new TimeSkippingWorkflowClient({
      connection: env.connection,
      namespace: this.#client.namespace,
    });
  }

  get #route() {
    return buildRoute({ kind: "work_item", projectId: this.world.projectId, itemId: this.itemId });
  }

  /** What an owner's start of the ticket does: the intake is stored, then the item gets it, started if need be. */
  start(): Promise<StartedWorkflow> {
    const intakeId = this.world.id("intake");
    this.world.intakes.set(intakeId, "received");
    return this.#client.signalWithStart(
      this.#route,
      "WorkItemWorkflow",
      itemStart(this.world.projectId, this.itemId),
      "pipeline.intakeReceived.v1",
      {
        projectId: this.world.projectId,
        intakeId,
        bindingRef: "binding-1",
        sourceEvent: {
          connectorInstanceId: "tickets-1",
          sourceEventId: `event-${intakeId}`,
          observedAt: AT,
          provenanceRef: "prov-1",
        },
      },
    );
  }

  /** The item's end. While this is awaited, the server skips every wait of the workflows. */
  end(): Promise<WorkItemResult> {
    return this.#within(this.#skipping.result<WorkItemResult>(this.#route.workflowId));
  }

  /**
   * The next approval the item asks for. An item that ends without asking fails the test. Time stands still
   * meanwhile: skipping would jump over the wait for the owner before the test can answer.
   */
  asked(): Promise<ApprovalRow> {
    const ended = this.#client
      .result(this.#route)
      .then((result) =>
        assert.fail(`ended as ${JSON.stringify(result)} before it asked; ${this.world.problems.join("; ")}`),
      );
    return this.#within(Promise.race([this.world.approvalAsked.next(), ended]));
  }

  #within<T>(answer: Promise<T>): Promise<T> {
    const late = once(AbortSignal.timeout(LIMIT_MS), "abort").then(() =>
      assert.fail(`still waiting after ${LIMIT_MS} ms; last calls: ${this.world.calls.slice(-6).join(", ")}`),
    );
    return Promise.race([answer, late]);
  }

  /** What the human desk does with a decision: it is stored, then the item is told. */
  async resolve(approval: ApprovalRow, state: "approved" | "denied" | "expired"): Promise<void> {
    approval.state = state;
    const { approvalId, scopeDigest } = approval.scope;
    const payload: PipelineApprovalResolved = { projectId: this.world.projectId, approvalId, scopeDigest, state };
    await dispatchSink(() => this.#client).dispatch({
      kind: "signal",
      route: this.#route,
      signal: "pipeline.approvalResolved.v1",
      payload,
    });
  }
}
