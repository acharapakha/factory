import { scheduleActivity } from "@temporalio/workflow";

// Not one of the usual proxies, but it takes an activity name all the same.
export async function flow(at: number): Promise<unknown> {
  return scheduleActivity("flow.greet.v1", [at], { startToCloseTimeout: "1 minute" });
}
