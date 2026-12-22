import { proxyActivities } from "@temporalio/workflow";

// The SDK's proxy, used directly: any name goes.
const { greet } = proxyActivities<{ greet(at: number): Promise<void> }>({ startToCloseTimeout: "1 minute" });

export async function flow(at: number): Promise<void> {
  await greet(at);
}
