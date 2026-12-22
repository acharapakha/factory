import { setHandler } from "@temporalio/workflow";
import { callActivity, receiveSignal } from "./generated/calls.ts";

// The definition is spread and its name overwritten, so the workflow receives an undeclared signal.
export async function flow(input: string, at: number): Promise<unknown> {
  setHandler({ ...receiveSignal("flow.wake.v1"), name: input }, () => undefined);
  return callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
