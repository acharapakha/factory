import * as wf from "@temporalio/workflow";

// The whole SDK under one name: its proxies come with it.
export async function flow(): Promise<void> {
  await wf.sleep(1);
}
