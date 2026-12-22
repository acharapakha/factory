import {
  ActivityContractError,
  type ImplementedActivity,
  type ProjectId,
  registerActivities,
} from "@acharapakha/factory-contracts";
import { CONTROL_QUEUE, hostQueue } from "@acharapakha/factory-contracts/temporal";
import { Context } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/common";
import {
  type ActivityExecuteInput,
  type ActivityInboundCallsInterceptor,
  NativeConnection,
  type Next,
  Worker,
  type WorkerOptions,
  type WorkflowBundleOption,
} from "@temporalio/worker";
import {
  assertNamespaceMode,
  DEPLOYMENT_NAME,
  NAMESPACE_MODE_PER_PROJECT,
  parseWorkflowIdTarget,
  projectNamespace,
  RouteMismatchError,
  verifyPayloadIds,
} from "./routes.ts";

/** Subset of Temporal activity Context.info verified by the route guard. */
export interface ActivityContextInfo {
  readonly workflowNamespace?: string | undefined;
  readonly taskQueue: string;
  readonly workflowExecution?: { readonly workflowId: string; readonly runId: string } | undefined;
  readonly activityType: string;
}

export interface ActivityGuardBinding {
  readonly projectId: ProjectId;
  readonly namespace: string;
  readonly taskQueue: string;
}

/**
 * Activity inbound interceptor that checks namespace, taskQueue, workflowId and any payload IDs
 * against the worker's bound project before invoking user code, and maps {@link ActivityContractError}
 * and {@link RouteMismatchError} to non-retryable Temporal {@link ApplicationFailure}.
 */
export function createActivityGuardInterceptor(
  binding: ActivityGuardBinding,
  readInfo: () => ActivityContextInfo = () => Context.current().info,
): Required<Pick<ActivityInboundCallsInterceptor, "execute">> {
  return {
    async execute(
      input: ActivityExecuteInput,
      next: Next<ActivityInboundCallsInterceptor, "execute">,
    ): Promise<unknown> {
      try {
        const info = readInfo();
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
        const target = parseWorkflowIdTarget(info.workflowExecution.workflowId);
        if (input.args.length > 0) {
          verifyPayloadIds(input.args[0], {
            projectId: binding.projectId,
            itemId: target.itemId,
            runId: target.runId,
            stepId: target.stepId,
          });
        }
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

export type WorkerRegistration =
  | {
      readonly role: "control";
      readonly projectId: ProjectId;
      readonly workflowBundle?: WorkflowBundleOption;
      readonly activities: readonly ImplementedActivity[];
      readonly buildId?: string;
    }
  | {
      readonly role: "host";
      readonly projectId: ProjectId;
      readonly hostId: string;
      readonly activities: readonly ImplementedActivity[];
      readonly buildId?: string;
    };

export interface ManagedWorker {
  run(): Promise<void>;
  shutdown(): void;
}

export interface WorkerCreateParams {
  readonly connection?: NativeConnection | undefined;
  readonly namespace: string;
  readonly taskQueue: string;
  readonly workflowBundle?: WorkflowBundleOption | undefined;
  readonly activities: Readonly<Record<string, (...args: never[]) => unknown>>;
  readonly buildId?: string | undefined;
  readonly interceptors: WorkerOptions["interceptors"];
}

export type WorkerFactory = (params: WorkerCreateParams) => Promise<ManagedWorker>;

const defaultWorkerFactory: WorkerFactory = async (params) => {
  const options: WorkerOptions = {
    ...(params.connection !== undefined ? { connection: params.connection } : {}),
    namespace: params.namespace,
    taskQueue: params.taskQueue,
    ...(params.workflowBundle !== undefined ? { workflowBundle: params.workflowBundle } : {}),
    activities: params.activities,
    ...(params.interceptors !== undefined ? { interceptors: params.interceptors } : {}),
    ...(params.buildId !== undefined
      ? {
          workerDeploymentOptions: {
            version: { deploymentName: DEPLOYMENT_NAME, buildId: params.buildId },
            useWorkerVersioning: true,
            defaultVersioningBehavior: "PINNED",
          },
        }
      : {}),
  };
  return Worker.create(options);
};

export interface CreateWorkersConfig {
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
  readonly workers: readonly ManagedWorker[];
  run(): Promise<void>;
  shutdown(): void;
}

/** Opens a native Temporal worker connection to `address`. */
export async function connectWorker(address: string): Promise<NativeConnection> {
  return NativeConnection.connect({ address });
}

/**
 * Creates verified Temporal workers for control (`control`) and host (`run.<hostId>`) queues.
 * Refuses `shared` namespace mode, duplicate `(namespace, taskQueue)` registrations, and invalid IDs.
 */
export async function createWorkers(config: CreateWorkersConfig): Promise<WorkerGroup> {
  assertNamespaceMode(config.namespaceMode ?? NAMESPACE_MODE_PER_PROJECT);
  if (config.registrations.length === 0) {
    throw new RouteMismatchError("createWorkers requires at least one worker registration");
  }

  const factory = config.workerFactory ?? defaultWorkerFactory;
  const seen = new Set<string>();
  const descriptors: WorkerDescriptor[] = [];
  const workers: ManagedWorker[] = [];

  for (const reg of config.registrations) {
    const namespace = projectNamespace(reg.projectId);
    const taskQueue = reg.role === "control" ? CONTROL_QUEUE : hostQueue(reg.hostId);
    if (
      reg.role === "host" &&
      (!/^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/.test(reg.hostId) || reg.hostId.includes(".."))
    ) {
      throw new RouteMismatchError(`invalid hostId: "${reg.hostId}"`);
    }
    const key = `${namespace}::${taskQueue}`;
    if (seen.has(key)) {
      throw new RouteMismatchError(`duplicate worker registration for ${namespace} on queue "${taskQueue}"`);
    }
    seen.add(key);

    const activities = registerActivities(reg.activities);
    const binding: ActivityGuardBinding = { projectId: reg.projectId, namespace, taskQueue };
    const interceptors: WorkerOptions["interceptors"] = {
      activity: [() => ({ inbound: createActivityGuardInterceptor(binding) })],
    };

    const worker = await factory({
      connection: config.connection,
      namespace,
      taskQueue,
      ...(reg.role === "control" && reg.workflowBundle !== undefined ? { workflowBundle: reg.workflowBundle } : {}),
      activities: activities as unknown as Readonly<Record<string, (...args: never[]) => unknown>>,
      buildId: reg.buildId,
      interceptors,
    });

    descriptors.push({ role: reg.role, projectId: reg.projectId, namespace, taskQueue, buildId: reg.buildId });
    workers.push(worker);
  }

  return {
    descriptors,
    workers,
    async run() {
      await Promise.all(workers.map((w) => w.run()));
    },
    shutdown() {
      for (const w of workers) w.shutdown();
    },
  };
}
