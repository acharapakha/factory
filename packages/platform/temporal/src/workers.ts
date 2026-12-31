import {
  ActivityContractError,
  type ImplementedActivity,
  type ProjectId,
  registerActivities,
} from "@acharapakha/factory-contracts";
import {
  type ActivityName,
  CONTROL_QUEUE,
  activities as declaredActivities,
  hostQueue,
} from "@acharapakha/factory-contracts/temporal";
import { Context } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/common";
import {
  type ActivityExecuteInput,
  type ActivityInboundCallsInterceptor,
  bundleWorkflowCode,
  type InjectedSinks,
  NativeConnection,
  type Next,
  Worker,
  type WorkerOptions,
  type WorkflowBundleOption,
} from "@temporalio/worker";
import { DEPLOYMENT_NAME } from "./deployment.ts";
import { verifyContract } from "./places.ts";
import {
  assertNamespaceMode,
  assertSegment,
  NAMESPACE_MODE_PER_PROJECT,
  parseWorkflowId,
  projectNamespace,
  RouteMismatchError,
  WORKFLOW_TYPE,
} from "./routes.ts";

/** The part of Temporal's activity context that the guard checks, and the client it takes away. */
export interface ActivityContext {
  readonly info: {
    readonly workflowNamespace?: string | undefined;
    readonly taskQueue: string;
    readonly workflowExecution?: { readonly workflowId: string } | undefined;
    readonly workflowType?: string | undefined;
    readonly activityType: string;
  };
  readonly client: unknown;
}

export interface ActivityGuardBinding {
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly taskQueue: string;
}

/**
 * Activity interceptor that runs before our code: it checks namespace, queue, calling workflow and
 * the payload's IDs against the worker's project, and hides the SDK's client from the activity.
 * Contract and route refusals become non-retryable {@link ApplicationFailure}s.
 */
export function createActivityGuardInterceptor(
  binding: ActivityGuardBinding,
  readContext: () => ActivityContext = () => Context.current(),
): Required<Pick<ActivityInboundCallsInterceptor, "execute">> {
  return {
    async execute(
      input: ActivityExecuteInput,
      next: Next<ActivityInboundCallsInterceptor, "execute">,
    ): Promise<unknown> {
      try {
        const context = readContext();
        const { info } = context;
        if (info.workflowNamespace !== binding.namespace) {
          throw new RouteMismatchError(
            `activity namespace "${info.workflowNamespace}" does not match worker namespace "${binding.namespace}"`,
          );
        }
        if (info.taskQueue !== binding.taskQueue) {
          throw new RouteMismatchError(
            `activity taskQueue "${info.taskQueue}" does not match worker taskQueue "${binding.taskQueue}"`,
          );
        }
        if (info.workflowExecution === undefined) {
          throw new RouteMismatchError("activity context is missing workflowExecution identity");
        }
        const { kind } = parseWorkflowId(info.workflowExecution.workflowId);
        if (info.workflowType === undefined || info.workflowType !== WORKFLOW_TYPE[kind]) {
          throw new RouteMismatchError(
            `workflow "${info.workflowExecution.workflowId}" can't have type "${info.workflowType}"`,
          );
        }
        verifyContract(
          "activity",
          info.activityType,
          binding.projectId,
          info.workflowExecution.workflowId,
          input.args[0],
        );
        // A guard against mistakes in our own code, not a security boundary: the SDK still holds the client it
        // builds on the worker's connection for every activity, and has no option to leave it out.
        Object.defineProperty(context, "client", {
          get: () => {
            throw new RouteMismatchError("activities get no Temporal client");
          },
        });
        return await next(input);
      } catch (error) {
        if (error instanceof RouteMismatchError) {
          throw ApplicationFailure.nonRetryable(error.message, error.code);
        }
        if (error instanceof ActivityContractError) {
          throw ApplicationFailure.nonRetryable(error.message, error.code, ...error.details);
        }
        throw error;
      }
    },
  };
}

interface RegisteredActivities {
  readonly activities: readonly ImplementedActivity[];
  /** What the workflows call on this queue. A call nobody answers waits for ever, so a missing one stops the start. */
  readonly calls?: readonly ActivityName[];
}

export type { InjectedSinks };
export type WorkerSinks = NonNullable<WorkerOptions["sinks"]>;

// Temporal awaits sink promises and logs failed calls with workflow details.
function wrapSinks(sinks: WorkerSinks): WorkerSinks {
  const failed = () => console.error("workflow_sink_failed");
  const wrapped: WorkerSinks = { ...sinks };
  for (const [name, methods] of Object.entries(sinks)) {
    const group = { ...methods };
    for (const [key, sink] of Object.entries(methods)) {
      group[key] = {
        ...sink,
        fn(info, ...args) {
          try {
            void sink.fn(info, ...args)?.catch(failed);
          } catch {
            failed();
          }
        },
      };
    }
    wrapped[name] = group;
  }
  return wrapped;
}

export type WorkerRegistration =
  | (RegisteredActivities & {
      readonly role: "control";
      readonly projectId: ProjectId;
      readonly workflowBundle: WorkflowBundleOption;
      readonly buildId?: string;
      readonly sinks?: WorkerSinks | undefined;
    })
  | (RegisteredActivities & {
      readonly role: "host";
      readonly projectId: ProjectId;
      readonly hostId: string;
      readonly sinks?: never;
    });

export interface ManagedWorker {
  run(): Promise<void>;
  shutdown(): void;
}

// Temporal needs a permit before it polls. A trial never grants one, even for eager tasks.
// Running the SDK normally keeps its startup checks, signal handling and connection cleanup.
const heldSlots = {
  type: "custom" as const,
  reserveSlot(_: unknown, signal: AbortSignal) {
    return new Promise<never>((_, reject) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  },
  tryReserveSlot: () => null,
  markSlotUsed() {},
  releaseSlot() {},
};
const heldTuner = {
  workflowTaskSlotSupplier: heldSlots,
  activityTaskSlotSupplier: heldSlots,
  localActivityTaskSlotSupplier: heldSlots,
  nexusTaskSlotSupplier: heldSlots,
};

export interface WorkerCreateParams {
  readonly tuner?: WorkerOptions["tuner"];
  readonly connection?: NativeConnection | undefined;
  readonly namespace: string;
  readonly taskQueue: string;
  readonly workflowBundle?: WorkflowBundleOption | undefined;
  readonly activities: Readonly<Record<string, (...args: never[]) => unknown>>;
  readonly buildId?: string | undefined;
  readonly interceptors: WorkerOptions["interceptors"];
  readonly sinks?: WorkerSinks | undefined;
}

export type WorkerFactory = (params: WorkerCreateParams) => Promise<ManagedWorker>;

const defaultWorkerFactory: WorkerFactory = async (params) => {
  const options: WorkerOptions = {
    ...(params.connection !== undefined ? { connection: params.connection } : {}),
    ...(params.tuner && { tuner: params.tuner }),
    namespace: params.namespace,
    taskQueue: params.taskQueue,
    ...(params.workflowBundle !== undefined ? { workflowBundle: params.workflowBundle } : {}),
    activities: params.activities,
    ...(params.interceptors !== undefined ? { interceptors: params.interceptors } : {}),
    ...(params.sinks !== undefined ? { sinks: params.sinks } : {}),
    ...(params.buildId !== undefined
      ? {
          workerDeploymentOptions: {
            version: { deploymentName: DEPLOYMENT_NAME, buildId: params.buildId },
            useWorkerVersioning: true,
            // Open work goes on with the build that serves now. `patched` keeps its stored progress valid.
            defaultVersioningBehavior: "AUTO_UPGRADE",
          },
        }
      : {}),
  };
  return Worker.create(options);
};

export interface CreateWorkersConfig {
  readonly held?: boolean;
  readonly connection?: NativeConnection | undefined;
  readonly namespaceMode?: string | undefined;
  readonly registrations: readonly WorkerRegistration[];
  readonly workerFactory?: WorkerFactory | undefined;
}

export interface WorkerDescriptor {
  readonly role: "control" | "host";
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly taskQueue: string;
  readonly buildId?: string | undefined;
}

export interface WorkerGroup {
  readonly descriptors: readonly WorkerDescriptor[];
  run(): Promise<void>;
  shutdown(): void;
  /** Stops the workers because of this error. `run` rejects with the first one, after ten seconds at the latest. */
  fail(error: unknown): void;
}

/** What one registration becomes, checked before anything connects. */
function planWorker(reg: WorkerRegistration): WorkerDescriptor & Omit<WorkerCreateParams, "connection"> {
  const { role, projectId } = reg;
  const namespace = projectNamespace(projectId);
  const taskQueue = role === "control" ? CONTROL_QUEUE : hostQueue(assertSegment("hostId", reg.hostId));
  if (role !== "control" && reg.sinks !== undefined) {
    throw new RouteMismatchError(`host worker on queue "${taskQueue}" cannot register workflow sinks`);
  }
  const registered = new Set<string>(reg.activities.map(({ name }) => name));
  const missing = (reg.calls ?? []).filter((name) => !registered.has(name));
  if (missing.length > 0) {
    throw new RouteMismatchError(
      `the workflows of ${namespace} call activities that nothing answers on queue "${taskQueue}": ${missing.join(", ")}`,
    );
  }
  if (reg.activities.length === 0) {
    throw new RouteMismatchError(`no ${role} activities are registered for ${namespace} on queue "${taskQueue}"`);
  }
  for (const { name } of reg.activities) {
    if (declaredActivities[name].execution !== role) {
      throw new RouteMismatchError(`${name} is no ${role} activity, so it can't run on queue "${taskQueue}"`);
    }
  }
  const binding: ActivityGuardBinding = { projectId, namespace, taskQueue };
  return {
    role,
    projectId,
    namespace,
    taskQueue,
    activities: registerActivities(reg.activities) as unknown as WorkerCreateParams["activities"],
    interceptors: { activity: [() => ({ inbound: createActivityGuardInterceptor(binding) })] },
    ...(role === "control" ? { workflowBundle: reg.workflowBundle, buildId: reg.buildId } : {}),
    ...(reg.sinks !== undefined ? { sinks: wrapSinks(reg.sinks) } : {}),
  };
}

function planWorkers(config: CreateWorkersConfig): ReturnType<typeof planWorker>[] {
  assertNamespaceMode(config.namespaceMode ?? NAMESPACE_MODE_PER_PROJECT);
  if (config.registrations.length === 0) {
    throw new RouteMismatchError("createWorkers requires at least one worker registration");
  }
  const plans = config.registrations.map(planWorker);
  const seen = new Set<string>();
  for (const { namespace, taskQueue } of plans) {
    const key = `${namespace}::${taskQueue}`;
    if (seen.has(key)) {
      throw new RouteMismatchError(`duplicate worker registration for ${namespace} on queue "${taskQueue}"`);
    }
    seen.add(key);
  }
  return plans;
}

/** How long the workers may take to stop after a failure. */
const STOP_WITHIN_MS = 10_000;

function groupOf(workers: readonly ManagedWorker[], descriptors: readonly WorkerDescriptor[]): WorkerGroup {
  const failures: unknown[] = [];
  const givenUp = Promise.withResolvers<void>();
  let limit: NodeJS.Timeout | undefined;
  let ended = false;
  const shutdown = (): void => {
    for (const worker of workers) {
      try {
        worker.shutdown();
      } catch {
        // The SDK throws when a worker has already stopped, which is what we want.
      }
    }
  };
  const fail = (error: unknown): void => {
    // Work that ends because the workers have stopped is no failure.
    if (ended) return;
    failures.push(error);
    shutdown();
    // The SDK leaves its open polls to the server to end. A server that is gone never does.
    limit ??= setTimeout(givenUp.resolve, STOP_WITHIN_MS);
  };
  return {
    descriptors,
    shutdown,
    fail,
    async run() {
      const running = Promise.all(workers.map((worker) => worker.run().catch(fail)));
      await Promise.race([running, givenUp.promise]);
      ended = true;
      clearTimeout(limit);
      if (failures.length > 0) throw failures[0];
    },
  };
}

/**
 * Creates verified Temporal workers for control (`control`) and host (`run.<hostId>`) queues.
 * Refuses `shared` namespace mode, duplicate queues, activities of the other role, workflow sinks on host workers,
 * empty registrations and missing activities that `calls` names.
 * When one worker fails, the group stops the others and `run` rejects with the first error, after `STOP_WITHIN_MS` at the
 * latest. A worker may still run then, so the caller ends the process. A normal stop has no limit.
 */
export async function createWorkers(config: CreateWorkersConfig): Promise<WorkerGroup> {
  const factory = config.workerFactory ?? defaultWorkerFactory;
  const plans = planWorkers(config);
  const workers: ManagedWorker[] = [];
  try {
    for (const { role: _role, projectId: _projectId, ...params } of plans) {
      workers.push(
        await factory({ connection: config.connection, ...params, ...(config.held && { tuner: heldTuner }) }),
      );
    }
  } catch (error) {
    // A created worker holds the connection until it has run and stopped.
    const group = groupOf(workers, []);
    const stopped = group.run();
    group.fail(error);
    await stopped.catch(() => {});
    throw error;
  }
  return groupOf(
    workers,
    plans.map(({ role, projectId, namespace, taskQueue, buildId }) => ({
      role,
      projectId,
      namespace,
      taskQueue,
      buildId,
    })),
  );
}

/** Bundles the workflows that `workflowsPath` exports, once for every project. */
export async function bundleWorkflows(workflowsPath: string): Promise<WorkflowBundleOption> {
  return bundleWorkflowCode({ workflowsPath });
}

/**
 * The life of a worker process: check the registrations, connect, run until a shutdown signal or
 * the first failure, then close the connection. The SDK stops the
 * workers on SIGINT and SIGTERM, also when the signal comes before they run. `onReady` is called once, when every
 * worker is connected. Held workers never poll. It may go on working beside them: when its promise rejects, the workers
 * stop and that error is the reason. As with `createWorkers`, a worker may still run after a failure, so the caller ends
 * the process.
 */
export async function runWorkers(
  address: string,
  config: Omit<CreateWorkersConfig, "connection">,
  onReady: () => unknown = () => {},
): Promise<void> {
  planWorkers(config);
  const connection = await NativeConnection.connect({ address });
  try {
    const group = await createWorkers({ ...config, connection });
    const running = group.run();
    void (async () => onReady())().catch(group.fail);
    await running;
  } catch (error) {
    await connection.close().catch(() => {});
    throw error;
  }
  await connection.close();
}
