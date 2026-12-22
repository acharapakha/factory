import { type ActivityName, callActivity } from "./generated/calls.ts";

// The name is computed, so no check can tell what is called.
export async function flow(name: ActivityName, at: number): Promise<unknown> {
  return callActivity(name, { startToCloseTimeout: "1 minute" }, at);
}
