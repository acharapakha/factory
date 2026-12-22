import { executeChild } from "temporal-sdk";

// The SDK under an alias the package declares.
export async function flow(): Promise<unknown> {
  return executeChild("AnyWorkflow", { workflowId: "any" });
}
