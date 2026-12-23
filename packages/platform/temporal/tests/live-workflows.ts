// Workflows bundled only by the live test (temporal.live.ts), under the names the client may start.

import { condition, defineSignal, defineUpdate, proxyActivities, setHandler } from "@temporalio/workflow";

interface Echo {
  readonly projectId: string;
  readonly itemId: string;
  readonly canary: string;
}

export async function WorkItemWorkflow(input: Echo | { kind: "start" }): Promise<unknown> {
  if ("canary" in input) return input;
  const received: unknown[] = [];
  let updates = 0;
  setHandler(defineSignal<[unknown]>("pipeline.intakeReceived.v1"), (payload) => {
    received.push(payload);
  });
  setHandler(defineUpdate<unknown, [{ commandKey: string }]>("pipeline.ownerCommand.v1"), (command) => {
    updates++;
    return { variant: "applied", operationRef: command.commandKey };
  });
  await condition(() => updates > 0 && received.length > 0);
  return { input, received, updates };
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
