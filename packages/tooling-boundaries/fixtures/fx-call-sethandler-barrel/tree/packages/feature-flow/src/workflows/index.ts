import { callActivity } from "./generated/calls.ts";
import { setHandler } from "./sdk.ts";

export async function flow(at: number): Promise<unknown> {
  setHandler({ type: "signal", name: "flow.anything.v1" } as never, () => undefined);
  return callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
}
