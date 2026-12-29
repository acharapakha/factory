// Workflows bundled only by the live test (temporal.postgres.ts), under the names the client may start.

import {
  condition,
  continueAsNew,
  defineSignal,
  defineUpdate,
  executeChild,
  proxyActivities,
  setHandler,
  startChild,
} from "@temporalio/workflow";

interface Echo {
  readonly projectId: string;
  readonly itemId: string;
  readonly canary: string;
}

interface InspectCase {
  readonly projectId: string;
  readonly itemId: string;
  readonly childRunId?: string | undefined;
  readonly continueOnce?: boolean | undefined;
  readonly holdOpen: boolean;
}

export async function WorkItemWorkflow(input: Echo | InspectCase | { kind: "start" }): Promise<unknown> {
  if ("canary" in input) return input;
  if ("holdOpen" in input) {
    if (input.childRunId !== undefined) {
      const childInput: ChildRunCase = {
        projectId: input.projectId,
        runId: input.childRunId,
        stageRuntime: { projectId: input.projectId },
        holdOpen: input.holdOpen,
      };
      if (input.holdOpen) {
        await startChild("session.RunWorkflow.v1", {
          workflowId: `run/${input.childRunId}`,
          parentClosePolicy: "ABANDON",
          args: [childInput],
        });
      } else {
        await executeChild("session.RunWorkflow.v1", {
          workflowId: `run/${input.childRunId}`,
          args: [childInput],
        });
      }
    }
    if (input.continueOnce) {
      return continueAsNew<typeof WorkItemWorkflow>({
        projectId: input.projectId,
        itemId: input.itemId,
        holdOpen: input.holdOpen,
      });
    }
    if (input.holdOpen) await condition(() => false);
    return { itemId: input.itemId, state: "done" };
  }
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

interface ChildRunCase {
  readonly projectId: string;
  readonly runId: string;
  readonly stageRuntime: { readonly projectId: string };
  readonly holdOpen: boolean;
}

/** Schedules one host activity, or holds/completes a child run for inspection tests. */
async function callHost(input: HostCall | ChildRunCase): Promise<unknown> {
  if ("holdOpen" in input) {
    if (input.holdOpen) await condition(() => false);
    return { runId: input.runId, state: "done" };
  }
  const { queue, request } = input;
  const host = proxyActivities<Record<string, (input: unknown) => Promise<unknown>>>({
    taskQueue: queue,
    scheduleToCloseTimeout: "20s",
  });
  const teardown = host["session.teardown.v1"];
  if (teardown === undefined) throw new Error("no activity proxy");
  return teardown(request);
}

export { callHost as "session.RunWorkflow.v1" };
