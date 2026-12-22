import * as calls from "./generated/calls.ts";

// A TypeScript import alias of a generated function.
import run = calls.callActivity;

export async function flow(at: number): Promise<unknown> {
  return run("flow.farewell.v1", { startToCloseTimeout: "1 minute" }, at);
}
