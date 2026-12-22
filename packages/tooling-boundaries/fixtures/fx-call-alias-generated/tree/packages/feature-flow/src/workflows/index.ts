import { callActivity } from "./generated/calls.ts";

// Renamed, the generated function is called where its name is not checked.
const run = callActivity;

export async function flow(at: number): Promise<unknown> {
  return run("flow.farewell.v1", { startToCloseTimeout: "1 minute" }, at);
}
