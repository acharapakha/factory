import { proxyActivities } from "@temporalio/workflow/lib/workflow";

// A subpath of the SDK holds the same functions.
export const activities = proxyActivities({ startToCloseTimeout: "1 minute" });
