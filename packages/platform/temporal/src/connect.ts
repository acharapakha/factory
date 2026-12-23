import { setTimeout as delay } from "node:timers/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { Connection } from "@temporalio/client";
import { clientFor } from "./client.ts";
import { DEPLOYMENT_NAME } from "./deployment.ts";

/** How long the server may take to learn of a worker that has just connected. */
const KNOWN_WITHIN_MS = 60_000;
const NOT_FOUND = 5;
const FAILED_PRECONDITION = 9;

/** A connection of its own for the client of one project. */
export async function connectProject(address: string, projectId: ProjectId) {
  const connection = await Connection.connect({ address, connectTimeout: "10s" });
  const client = clientFor(connection, projectId);
  return {
    client,
    /**
     * Makes this build the one that new workflows start on. Without it the server keeps them waiting, although a
     * worker of the build runs. Workflows that are open stay with the build they started on.
     */
    async serveBuild(buildId: string, signal: AbortSignal): Promise<void> {
      const until = Date.now() + KNOWN_WITHIN_MS;
      for (;;) {
        try {
          await connection.workflowService.setWorkerDeploymentCurrentVersion({
            namespace: client.namespace,
            deploymentName: DEPLOYMENT_NAME,
            buildId,
            identity: DEPLOYMENT_NAME,
            // An earlier build may have served a queue that no longer exists.
            ignoreMissingTaskQueues: true,
          });
          return;
        } catch (error) {
          const code = error instanceof Error && "code" in error ? error.code : undefined;
          if ((code !== NOT_FOUND && code !== FAILED_PRECONDITION) || Date.now() > until) throw error;
        }
        await delay(500, undefined, { signal });
      }
    },
    close: () => connection.close(),
  };
}
