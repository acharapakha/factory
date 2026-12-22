// Control: a workflow with only @temporalio/workflow imports.
import { sleep } from "@temporalio/workflow";

export async function clean(): Promise<void> {
  await sleep("1s");
}
