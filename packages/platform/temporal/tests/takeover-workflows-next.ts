import { patched, sleep } from "@temporalio/workflow";
import { workflowsOf } from "./takeover-workflows.ts";

const { item, run } = workflowsOf("new", async () => {
  // A step that the older build doesn't have.
  if (patched("takeover-extra-step")) await sleep("100ms");
});

export { item as WorkItemWorkflow, run as "session.RunWorkflow.v1" };
