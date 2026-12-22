// Build A of the "stage" workflow.
import { condition, defineSignal, proxyActivities, setHandler, setWorkflowOptions } from "@temporalio/workflow";

const { step } = proxyActivities<{ step(name: string): Promise<string> }>({ startToCloseTimeout: "10s" });
export const go = defineSignal("go");

export async function stage(): Promise<string[]> {
  let released = false;
  setHandler(go, () => {
    released = true;
  });
  const out = ["code=A"];
  out.push(await step("prepare"));
  await condition(() => released);
  out.push(await step("finish"));
  return out;
}
setWorkflowOptions({ versioningBehavior: "PINNED" }, stage);
