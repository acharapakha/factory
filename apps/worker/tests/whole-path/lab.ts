// One item through the real workflows: the worker's own workflow bundle, the workers and client of production, and
// the table's activities, on Temporal's time-skipping server.

import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ActivityContractError,
  type ImplementedActivity,
  implementActivity,
  type PipelineApprovalResolved,
  validateAssignmentId,
  validateItemId,
  validateProjectId,
  validateRunId,
  validateWorkTypePackEntry,
  type WorkDefinition,
} from "@acharapakha/factory-contracts";
import type { ItemId, ProjectId, RunId } from "@acharapakha/factory-contracts/kernel";
import { activities, activityNames } from "@acharapakha/factory-contracts/temporal";
import { workflowTiming } from "@acharapakha/factory-features/pipeline/activities";
import type { WorkItemResult, WorkItemStart } from "@acharapakha/factory-features/pipeline/workflows";
import {
  buildRoute,
  bundleWorkflows,
  clientFor,
  createWorkers,
  dispatchSink,
  type ProjectTemporalClient,
  projectNamespace,
  type StartedWorkflow,
} from "@acharapakha/factory-platform/temporal";
import "@acharapakha/factory-testkit/temporal-log";
import { TestWorkflowEnvironment, TimeSkippingWorkflowClient } from "@temporalio/testing";
import { ApplicationFailure } from "@temporalio/workflow";
import { parse } from "yaml";
import { AT } from "./item-stand-ins.ts";
import { HOST, PROFILE, PROVIDER } from "./run-stand-ins.ts";
import type { Line } from "./table.ts";
import { type ApprovalRow, type TurnRow, World } from "./world.ts";

export function checked<T extends string>(id: string, valid: (value: unknown) => value is T): T {
  if (!valid(id)) expect.unreachable(`${id} is not a valid ID`);
  return id;
}

/** Longer than any step here takes. A workflow that waits for ever then fails its test instead of the whole job. */
const LIMIT_MS = 20_000;

/** The type the first real tickets run with, as the ticket pack ships it. */
export function shippedType(name = "ticket-first"): WorkDefinition {
  const file = new URL(`../../../../packages/packs/pack-ticket/work-types/${name}.yaml`, import.meta.url);
  const entry: unknown = parse(readFileSync(file, "utf8"));
  if (!validateWorkTypePackEntry(entry)) expect.unreachable();
  return entry.definition;
}
const WORK_TYPE = shippedType();

export const itemStart = (projectId: ProjectId, itemId: ItemId): WorkItemStart => ({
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
    ship: { gates: ["ship_gate"], tasks: [] },
  },
  intake: { projectId, sourceConnectorId: "tickets-1", sourceObjectId: `ticket-${itemId}` },
  lineageDepth: 0,
  riskRef: "risk-1",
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
  expect(named.size, "the table names an activity twice").toBe(table.length);
  return activityNames.map((name) => {
    const unnamed = () => implementActivity(name, async () => world.refuse(`${name} was called, but has no line`));
    const bound = named.get(name)?.bind(world) ?? unnamed();
    expect(bound.name, "a line binds another activity than it names").toBe(name);
    return watched(bound, world);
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

  /**
   * Runs `script` with one new ticket, while the workers of the project's control and host queues run. `startOf` gives
   * the item's start where the test builds its own.
   */
  async ticket(
    table: readonly Line[],
    script: (ticket: Ticket) => Promise<void>,
    startOf?: (projectId: ProjectId) => Promise<WorkItemStart>,
  ): Promise<void> {
    this.#count += 1;
    // A project of its own, so a workflow that a failed test leaves behind can't call into the next one's world.
    const id = `11111111-aaaa-4111-8111-${String(this.#count).padStart(12, "0")}`;
    const projectId = checked(id, validateProjectId);
    const world = new World(projectId);
    const bound = bindTable(table, world);
    const on = (role: "control" | "host") => bound.filter(({ name }) => activities[name].execution === role);
    const sinks = workflowTiming({ projectId }, projectNamespace(projectId), async (_, interval) => {
      world.intervals.push(interval);
    });
    const workers = await createWorkers({
      connection: this.#env.nativeConnection,
      registrations: [
        { role: "control", projectId, workflowBundle: this.#bundle, activities: on("control"), sinks },
        { role: "host", projectId, hostId: HOST, activities: on("host") },
      ],
    });
    const running = workers.run();
    try {
      const start =
        (await startOf?.(projectId)) ?? itemStart(projectId, checked(`item-${this.#count}`, validateItemId));
      await script(new Ticket(this.#env, world, start));
    } finally {
      // A worker ends only when its activities have.
      world.hold?.resolve();
      workers.shutdown();
      await running;
    }
  }
}

export class Ticket {
  readonly world: World;
  readonly itemId: ItemId;
  readonly #start: WorkItemStart;
  readonly #env: TestWorkflowEnvironment;
  readonly #client: ProjectTemporalClient;
  readonly #skipping: TimeSkippingWorkflowClient;

  constructor(env: TestWorkflowEnvironment, world: World, start: WorkItemStart) {
    this.world = world;
    this.itemId = start.itemId;
    this.#start = start;
    this.#env = env;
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
    return this.#client.signalWithStart(this.#route, "WorkItemWorkflow", this.#start, "pipeline.intakeReceived.v1", {
      projectId: this.world.projectId,
      intakeId,
      bindingRef: "binding-1",
      sourceEvent: {
        connectorInstanceId: "tickets-1",
        sourceEventId: `event-${intakeId}`,
        observedAt: AT,
        provenanceRef: "prov-1",
      },
    });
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
        expect.unreachable(`ended as ${JSON.stringify(result)} before it asked; ${this.world.problems.join("; ")}`),
      );
    return this.#within(Promise.race([this.world.approvalAsked.next(), ended]));
  }

  #within<T>(answer: Promise<T>): Promise<T> {
    const late = once(AbortSignal.timeout(LIMIT_MS), "abort").then(() =>
      expect.unreachable(`still waiting after ${LIMIT_MS} ms; last calls: ${this.world.calls.slice(-6).join(", ")}`),
    );
    return Promise.race([answer, late]);
  }

  /** Wait in server time inside a stand-in. The test must also let the server skip time. */
  async delay(ms: number, afterRun?: RunId): Promise<void> {
    if (afterRun) {
      const route = buildRoute({ kind: "run", projectId: this.world.projectId, runId: afterRun });
      // A failed run has closed too. The item decides what that failure means.
      await this.#within(this.#client.result(route)).catch(async (error: unknown) => {
        if ((await this.#client.inspect(route)).state !== "closed") throw error;
      });
    }
    await this.#env.sleep(ms);
  }

  /** Let the server skip waits while the test or a held turn waits for an event. */
  async skipping<T>(answer: Promise<T>): Promise<T> {
    const clock = this.#env.connection.testService;
    if (!clock) expect.unreachable();
    await clock.unlockTimeSkipping({});
    try {
      return await answer;
    } finally {
      await clock.lockTimeSkipping({});
    }
  }

  /** The run of the next turn that a test holds open. */
  turnHeld(): Promise<RunId> {
    return this.#within(this.world.turnStarted.next());
  }

  /** The next turn a run commits. */
  committed(): Promise<TurnRow> {
    return this.#within(this.world.turnCommitted.next());
  }

  /** What messaging does for a run that has mail: the run may take its next turn. */
  async mail(): Promise<void> {
    const [run] = this.world.runs.values();
    const { runId, work } = this.world.known(run, "the item's run");
    await dispatchSink(() => this.#client).dispatch({
      kind: "signal",
      route: buildRoute({ kind: "run", projectId: this.world.projectId, runId }),
      signal: "session.mailboxReady.v1",
      payload: {
        projectId: this.world.projectId,
        recipientAssignmentId: checked(work?.assignmentId ?? "", validateAssignmentId),
      },
    });
  }

  /** The next time one of the item's runs comes to this state. */
  async runIs(wanted: string): Promise<RunId> {
    for (;;) {
      const { runId, state } = await this.#within(this.world.runStates.next());
      if (state === wanted) return checked(runId, validateRunId);
    }
  }

  /** What the relay does with a stored command of the owner. Gives the code of a refusal, or null. */
  async command(variant: "stop" | "resume" | "cancel" | "pause", runId?: RunId): Promise<string | null> {
    const commandKey = randomUUID();
    const payload = {
      variant,
      commandKey,
      projectId: this.world.projectId,
      itemId: this.itemId,
      ...(runId && { runId }),
    };
    const sent = dispatchSink(() => this.#client).dispatch({
      kind: "update",
      route: this.#route,
      update: "pipeline.ownerCommand.v1",
      payload,
    });
    try {
      await this.#within(sent);
      return null;
    } catch (error) {
      if (error instanceof Error && error.cause instanceof ApplicationFailure) return error.cause.type ?? "unnamed";
      throw error;
    }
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
