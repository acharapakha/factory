import { callActivity } from "./generated/calls.ts";

// A literal name the charter does not declare.
export async function flow(at: number): Promise<unknown> {
  return callActivity("flow.farewell.v1", { startToCloseTimeout: "1 minute" }, at);
}
