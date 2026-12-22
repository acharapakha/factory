import { callActivity } from "../../../features/flow/src/workflows/generated/calls.ts";

// A shared unit calls a feature's generated function with whatever name it is given.
export function run(name: string, at: number): Promise<unknown> {
  return callActivity(name as "flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
