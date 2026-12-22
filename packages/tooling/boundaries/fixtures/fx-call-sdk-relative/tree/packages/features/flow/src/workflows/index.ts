import { proxyActivities } from "../../../../node_modules/@temporalio/workflow/lib/index.js";

// The SDK reached by a path into the install folder instead of by name.
export const activities = proxyActivities({ startToCloseTimeout: "1 minute" });
