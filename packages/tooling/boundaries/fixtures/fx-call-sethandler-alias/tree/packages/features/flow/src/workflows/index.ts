import { setHandler as on } from "@temporalio/workflow";
import { callActivity } from "./generated/calls.ts";

// setHandler under another name.
export async function flow(input: string, at: number): Promise<unknown> {
  on({ type: "signal", name: input } as never, () => undefined);
  return callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
