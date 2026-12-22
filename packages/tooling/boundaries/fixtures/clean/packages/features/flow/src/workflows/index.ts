import { step } from "@fixture/domain/alpha";
import { callActivity } from "./generated/calls.ts";

export async function flow(at: number): Promise<number> {
  await callActivity("flow.greet.v1", { startToCloseTimeout: "1 minute" }, at);
  return step({ at });
}
