import { setHandler } from "@temporalio/workflow";
import { receiveSignal } from "./generated/calls.ts";

// The definition is renamed after it is made, then handed to setHandler.
export async function flow(input: string): Promise<void> {
  const wake = receiveSignal("flow.wake.v1");
  Object.assign(wake, { name: input });
  setHandler(wake, () => undefined);
}
