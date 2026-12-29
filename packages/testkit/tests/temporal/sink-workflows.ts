import { proxySinks, type Sinks } from "@temporalio/workflow";
import { "session.RunWorkflow.v1" as callHost } from "./live-workflows.ts";

export interface ObservationSinks extends Sinks {
  observations: {
    record(step: string): void;
  };
}

const { observations } = proxySinks<ObservationSinks>();

async function observed(input: Parameters<typeof callHost>[0]): Promise<unknown> {
  observations.record("before");
  const result = await callHost(input);
  observations.record("after");
  return result;
}

export { observed as "session.RunWorkflow.v1" };
