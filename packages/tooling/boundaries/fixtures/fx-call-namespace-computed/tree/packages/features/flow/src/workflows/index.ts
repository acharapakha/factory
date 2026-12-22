import * as calls from "./generated/calls.ts";

// The function is picked by a computed key.
export async function flow(fn: "callActivity" | "callLocalActivity", at: number): Promise<unknown> {
  return calls[fn]("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
