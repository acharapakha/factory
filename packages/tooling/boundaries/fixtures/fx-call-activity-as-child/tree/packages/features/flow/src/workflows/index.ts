import { executeChild } from "./generated/calls.ts";

// A declared activity name, started as a child workflow the charter does not declare.
export async function flow(): Promise<unknown> {
  return executeChild("flow.greet.v1", { workflowId: "child" });
}
