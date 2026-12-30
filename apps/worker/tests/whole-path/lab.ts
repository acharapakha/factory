// One item through the worker's workflow bundle and activity guards on a virtual clock.

import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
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
  createWorkers,
  projectNamespace,
  type StartedWorkflow,
} from "@acharapakha/factory-platform/temporal";
import { MemoryTemporal, workflowBundle } from "@acharapakha/factory-testkit/memory-temporal";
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
  readonly #bundle: Awaited<ReturnType<typeof workflowBundle>>;
  #env?: MemoryTemporal;
  #count = 0;
  /** The workers of the ticket that runs, for a test that stops the factory and starts it again. */
  startWorkers: () => Promise<void> = async () => {};
  stopWorkers: () => Promise<void> = async () => {};

  private constructor(bundle: Awaited<ReturnType<typeof workflowBundle>>) {
    this.#bundle = bundle;
  }

  static async open(): Promise<Lab> {
    const path = fileURLToPath(new URL("../../src/bindings/workflows.ts", import.meta.url));
    return new Lab(await workflowBundle(path));
  }

  async close(): Promise<void> {
    await this.#env?.teardown();
  }

  /**
   * Runs `script` with one new ticket, while the workers of the project's control and host queues run. `startOf` gives
   * the item's start where the test builds its own.
   */
  async ticket(
    table: readonly Line[],
    script: (ticket: Ticket) => Promise<void>,
    startOf?: (projectId: ProjectId) => Promise<WorkItemStart>,
    id = `11111111-aaaa-4111-8111-${String(this.#count + 1).padStart(12, "0")}`,
  ): Promise<void> {
    await this.close();
    this.#count += 1;
    // A project of its own, so a workflow that a failed test leaves behind can't call into the next one's world.
    const projectId = checked(id, validateProjectId);
    // Keep each workflow's context isolated when the item and its child run exchange signals.
    const env = new MemoryTemporal(this.#bundle, activityNames, {
      namespace: projectNamespace(projectId),
    });
    this.#env = env;
    const world = new World(projectId);
    const bound = bindTable(table, world);
    const on = (role: "control" | "host") => bound.filter(({ name }) => activities[name].execution === role);
    const sinks = workflowTiming({ projectId }, projectNamespace(projectId), async (_, interval) => {
      world.intervals.push(interval);
    });
    const create = () =>
      createWorkers({
        workerFactory: async ({ taskQueue, activities, sinks, interceptors }) => {
          const worker = env.worker({
            taskQueue,
            activities: activities as Record<string, (input: unknown) => Promise<unknown>>,
            ...(sinks && { sinks }),
            interceptors: interceptors?.activity ?? [],
          });
          const stopped = Promise.withResolvers<void>();
          return {
            run: () => stopped.promise,
            shutdown() {
              worker.shutdown();
              stopped.resolve();
            },
          };
        },
        registrations: [
          { role: "control", projectId, workflowBundle: this.#bundle, activities: on("control"), sinks },
          { role: "host", projectId, hostId: HOST, activities: on("host") },
        ],
      });
    this.startWorkers = async () => {
      const workers = await create();
      const running = workers.run();
      this.stopWorkers = async () => {
        workers.shutdown();
        await running;
      };
    };
    await this.startWorkers();
    try {
      const start =
        (await startOf?.(projectId)) ?? itemStart(projectId, checked(`item-${this.#count}`, validateItemId));
      await script(new Ticket(env, world, start));
    } finally {
      // A worker ends only when its activities have.
      world.hold?.resolve();
      await this.stopWorkers();
    }
  }
}

export class Ticket {
  readonly world: World;
  readonly itemId: ItemId;
  readonly #start: WorkItemStart;
  readonly #env: MemoryTemporal;
  readonly #handle;

  constructor(env: MemoryTemporal, world: World, start: WorkItemStart) {
    this.world = world;
    this.itemId = start.itemId;
    this.#start = start;
    this.#env = env;
    this.#handle = env.getHandle(this.#route.workflowId);
  }

  get #route() {
    return buildRoute({ kind: "work_item", projectId: this.world.projectId, itemId: this.itemId });
  }

  /** What an owner's start of the ticket does: the intake is stored, then the item gets it, started if need be. */
  async start(): Promise<StartedWorkflow> {
    const intakeId = this.world.id("intake");
    this.world.intakes.set(intakeId, "received");
    const { workflowId, taskQueue } = this.#route;
    const { signaledRunId } = await this.#env.signalWithStart("WorkItemWorkflow", {
      workflowId,
      taskQueue,
      workflowIdReusePolicy: "REJECT_DUPLICATE",
      args: [this.#start],
      signal: "pipeline.intakeReceived.v1",
      signalArgs: [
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
      ],
    });
    return { workflowId, firstExecutionRunId: signaledRunId };
  }

  /** A replacement worker restores the stored execution before receiving further input. */
  replay(): Promise<void> {
    return this.#env.replay(this.#route.workflowId);
  }

  end(): Promise<WorkItemResult> {
    return this.#handle.result<WorkItemResult>();
  }

  /** Leave the clock still until the test explicitly lets it skip. */
  asked(): Promise<ApprovalRow> {
    return this.world.approvalAsked.next();
  }

  async delay(ms: number, afterRun?: RunId): Promise<void> {
    if (afterRun) {
      const route = buildRoute({ kind: "run", projectId: this.world.projectId, runId: afterRun });
      const run = this.#env.getHandle(route.workflowId);
      // A failed run has closed too. The item decides what that failure means.
      await run.result().catch(async (error: unknown) => {
        if (!(await run.describe()).closeTime) throw error;
      });
    }
    await this.#env.sleep(ms);
  }

  skipping<T>(answer: Promise<T>): Promise<T> {
    return this.#env.skipUntil(answer);
  }

  /** The run of the next turn that a test holds open. */
  turnHeld(): Promise<RunId> {
    return this.world.turnStarted.next();
  }

  /** The next turn a run commits. */
  committed(): Promise<TurnRow> {
    return this.world.turnCommitted.next();
  }

  /** What messaging does for a run that has mail: the run may take its next turn. */
  async mail(): Promise<void> {
    const [run] = this.world.runs.values();
    const { runId, work } = this.world.known(run, "the item's run");
    const route = buildRoute({ kind: "run", projectId: this.world.projectId, runId });
    await this.#env.getHandle(route.workflowId).signal("session.mailboxReady.v1", {
      projectId: this.world.projectId,
      recipientAssignmentId: checked(work?.assignmentId ?? "", validateAssignmentId),
    });
  }

  /** The next time one of the item's runs comes to this state. */
  async runIs(wanted: string): Promise<RunId> {
    for (;;) {
      const { runId, state } = await this.world.runStates.next();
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
    try {
      await this.#handle.executeUpdate("pipeline.ownerCommand.v1", { args: [payload] });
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
    await this.#handle.signal("pipeline.approvalResolved.v1", payload);
  }
}
