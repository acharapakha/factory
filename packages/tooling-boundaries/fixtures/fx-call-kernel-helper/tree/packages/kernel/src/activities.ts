import { proxyActivities } from "@temporalio/workflow";

// A helper in a unit any workflow may import, handing on the SDK's proxy.
export const anyActivity = proxyActivities<Record<string, (input: unknown) => Promise<unknown>>>({
  startToCloseTimeout: "1 minute",
});
