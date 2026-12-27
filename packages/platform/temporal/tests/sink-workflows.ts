// Workflows bundled by the sink and replay tests, under the names the client may start.

import { proxyActivities, proxySinks, type Sinks } from "@temporalio/workflow";

export interface ObservationSinks extends Sinks {
  observations: {
    record(step: string): void;
  };
}

const { observations } = proxySinks<ObservationSinks>();

interface HostCall {
  readonly projectId: string;
  readonly runId: string;
  readonly queue: string;
  readonly request: unknown;
}

async function callHost({ queue, request }: HostCall): Promise<unknown> {
  observations.record("before");
  const host = proxyActivities<Record<string, (input: unknown) => Promise<unknown>>>({
    taskQueue: queue,
    scheduleToCloseTimeout: "20s",
  });
  const teardown = host["session.teardown.v1"];
  if (teardown === undefined) throw new Error("no activity proxy");
  const result = await teardown(request);
  observations.record("after");
  return result;
}

export { callHost as "session.RunWorkflow.v1" };
