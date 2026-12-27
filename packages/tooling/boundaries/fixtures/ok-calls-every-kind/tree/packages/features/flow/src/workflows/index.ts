import { condition, proxySinks, setHandler } from "@temporalio/workflow";
import {
  callActivity,
  callLocalActivity,
  cancelExternal,
  continueAsNew,
  executeChild,
  receiveSignal,
  receiveUpdate,
  signalExternal,
  startChild,
} from "./generated/calls.ts";

// Every generated function, each called with a declared name as a literal.
export async function flow(at: number): Promise<unknown> {
  const { timing } = proxySinks<{ timing: { started(at: number): void } }>();
  timing.started(at);
  let woken = false;
  setHandler(receiveSignal("flow.wake.v1"), () => {
    woken = true;
  });
  setHandler(receiveUpdate("flow.steer.v1"), (input: unknown) => input);
  await callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
  await callLocalActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
  const child = await startChild("flow.ChildWorkflow.v1", { workflowId: "child", args: [at] });
  await signalExternal("flow.poke.v1", child.workflowId, at);
  await cancelExternal("flow.ChildWorkflow.v1", child.workflowId);
  await condition(() => woken);
  if (at > 1) return continueAsNew(at - 1);
  return executeChild("flow.ChildWorkflow.v1", { workflowId: "last" });
}
