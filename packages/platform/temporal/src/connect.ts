import { setTimeout as delay } from "node:timers/promises";
import type { ProjectId } from "@acharapakha/factory-contracts";
import { Connection } from "@temporalio/client";
import { clientFor } from "./client.ts";
import { DEPLOYMENT_NAME } from "./deployment.ts";

/** How long the server may take to learn of a worker that has just connected, and to answer. */
const KNOWN_WITHIN_MS = 60_000;
/** The server doesn't know the worker yet: not found, failed precondition. */
const UNKNOWN_YET: readonly unknown[] = [5, 9];
/** The server gives no answer: deadline exceeded, unavailable. */
const NO_ANSWER: readonly unknown[] = [4, 14];

/** A connection of its own for the client of one project. */
export async function connectProject(address: string, projectId: ProjectId) {
  const connection = await Connection.connect({ address, connectTimeout: "10s" });
  const client = clientFor(connection, projectId);
  return {
    client,
    /**
     * Makes this build the one that new workflows start on. Without it the server keeps them waiting, although a
     * worker of the build runs. Workflows that are open stay with the build they started on.
     * A server that takes calls and doesn't answer them is given up after `withinMs` too.
     */
    async serveBuild(buildId: string, signal: AbortSignal, withinMs = KNOWN_WITHIN_MS): Promise<void> {
      const began = Date.now();
      const until = began + withinMs;
      for (;;) {
        try {
          await connection.withDeadline(until, () =>
            connection.workflowService.setWorkerDeploymentCurrentVersion({
              namespace: client.namespace,
              deploymentName: DEPLOYMENT_NAME,
              buildId,
              identity: DEPLOYMENT_NAME,
              // An earlier build may have served a queue that no longer exists.
              ignoreMissingTaskQueues: true,
            }),
          );
          return;
        } catch (error) {
          const code = error instanceof Error && "code" in error ? error.code : undefined;
          if (!UNKNOWN_YET.includes(code) && !NO_ANSWER.includes(code)) throw error;
          if (NO_ANSWER.includes(code) || Date.now() > until) {
            const seconds = Math.round((Date.now() - began) / 1000);
            throw new Error(
              `Temporal isn't ready: it did not accept this worker after ${seconds} s. \`pnpm stack:logs temporal\` shows why. Then run \`pnpm stack:down\` and start again`,
              { cause: error },
            );
          }
        }
        await delay(500, undefined, { signal });
      }
    },
    close: () => connection.close(),
  };
}
