import { callActivity } from "./generated/calls.ts";

// A zone loads a module whose name is only known at run time.
export async function flow(part: string, at: number): Promise<unknown> {
  await import(part);
  return callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
