import { setTimeout as delay } from "node:timers/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { Connection, isGrpcServiceError, isRetryableError } from "@temporalio/client";
import { scopedClient } from "./client.ts";
import { DEPLOYMENT_NAME } from "./deployment.ts";

/** How long the server may take to learn of a worker that has just connected, and to answer. */
const KNOWN_WITHIN_MS = 60_000;
/** The server doesn't know the worker yet: not found, failed precondition. */
const UNKNOWN_YET: readonly number[] = [5, 9];

interface BuildClock {
  timeout(ms: number): AbortSignal;
  retry(signal: AbortSignal): Promise<void>;
}

const buildClock: BuildClock = {
  timeout: (ms) => AbortSignal.timeout(ms),
  retry: (signal) => delay(500, undefined, { signal }),
};

/** A connection of its own for the client of one project. */
export async function connectProject(address: string, projectId: ProjectId, clock: BuildClock = buildClock) {
  const connection = await Connection.connect({ address, connectTimeout: "10s" });
  const client = scopedClient(connection, projectId, {});
  // The SDK's own retry can't be stopped: it goes on after a limit and fails when the connection is closed.
  const once = await Connection.connect({ address, connectTimeout: "10s", interceptors: [] }).catch(async (error) => {
    await connection.close();
    throw error;
  });
  return {
    client,
    /**
     * Makes this build the one that new workflows start on. Without it the server keeps them waiting, although a
     * worker of the build runs. Open workflows go on with this build too.
     * All of it ends after `withinMs`, or as soon as `signal` is aborted.
     */
    async serveBuild(buildId: string, signal: AbortSignal, withinMs = KNOWN_WITHIN_MS): Promise<void> {
      signal.throwIfAborted();
      const began = Date.now();
      const limit = clock.timeout(withinMs);
      const over = AbortSignal.any([signal, limit]);
      const register = () =>
        once.workflowService.setWorkerDeploymentCurrentVersion({
          namespace: client.namespace,
          deploymentName: DEPLOYMENT_NAME,
          buildId,
          identity: DEPLOYMENT_NAME,
          // An earlier build may have served a queue that no longer exists.
          ignoreMissingTaskQueues: true,
        });
      // Workers once tied a workflow to the build it began on. Such a workflow would wait for that build for ever.
      const moveOpenWork = async () => {
        const { namespace } = client;
        let nextPageToken: Uint8Array | undefined;
        do {
          const page = await once.workflowService.listWorkflowExecutions({
            namespace,
            query: "ExecutionStatus = 'Running' AND TemporalWorkflowVersioningBehavior = 'Pinned'",
            ...(nextPageToken && { nextPageToken }),
          });
          for (const { execution } of page.executions) {
            if (!execution) continue;
            await once.workflowService
              .updateWorkflowExecutionOptions({
                namespace,
                workflowExecution: execution,
                workflowExecutionOptions: { versioningOverride: { autoUpgrade: true } },
                updateMask: { paths: ["versioning_override"] },
                identity: DEPLOYMENT_NAME,
              })
              .catch((error: unknown) => {
                // It has ended meanwhile.
                if (!(isGrpcServiceError(error) && error.code === 5)) throw error;
              });
          }
          nextPageToken = page.nextPageToken?.length ? page.nextPageToken : undefined;
        } while (nextPageToken);
      };
      for (;;) {
        try {
          await once.withAbortSignal(over, async () => {
            await register();
            await moveOpenWork();
          });
          return;
        } catch (error) {
          const again = isGrpcServiceError(error) && (UNKNOWN_YET.includes(error.code) || isRetryableError(error));
          if (again) await clock.retry(over).catch(() => {});
          signal.throwIfAborted();
          if (limit.aborted) {
            const seconds = Math.round((Date.now() - began) / 1000);
            throw new Error(
              `Temporal isn't ready: it did not accept this worker after ${seconds} s. \`pnpm stack:logs temporal\` shows why. Then run \`pnpm stack:down\` and start again`,
              { cause: error },
            );
          }
          if (!again) throw error;
        }
      }
    },
    async close() {
      await Promise.all([connection.close(), once.close()]);
    },
  };
}
