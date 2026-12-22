// Workflows bundled only by the live test (temporal.live.ts), under the names the client may start.

import { proxyActivities } from "@temporalio/workflow";

interface Echo {
  readonly projectId: string;
  readonly itemId: string;
  readonly canary: string;
}

export async function WorkItemWorkflow(input: Echo): Promise<Echo> {
  return input;
}

interface HostCall {
  readonly projectId: string;
  readonly runId: string;
  readonly queue: string;
  readonly request: unknown;
}

/** Schedules one host activity and returns its result. */
async function callHost({ queue, request }: HostCall): Promise<unknown> {
  const host = proxyActivities<Record<string, (input: unknown) => Promise<unknown>>>({
    taskQueue: queue,
    scheduleToCloseTimeout: "20s",
  });
  const teardown = host["session.teardown.v1"];
  if (teardown === undefined) throw new Error("no activity proxy");
  return teardown(request);
}

export { callHost as "session.RunWorkflow.v1" };
