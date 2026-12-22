// Build B of the "stage" workflow: a new "audit" activity type runs before "prepare",
// so B's command sequence differs from A's from the first workflow task on.
import { condition, defineSignal, proxyActivities, setHandler, setWorkflowOptions } from "@temporalio/workflow";

const { step, audit } = proxyActivities<{ step(name: string): Promise<string>; audit(): Promise<string> }>({
  startToCloseTimeout: "10s",
});
export const go = defineSignal("go");

export async function stage(): Promise<string[]> {
  let released = false;
  setHandler(go, () => {
    released = true;
  });
  const out = ["code=B"];
  out.push(await audit());
  out.push(await step("prepare"));
  await condition(() => released);
  out.push(await step("finish"));
  return out;
}
setWorkflowOptions({ versioningBehavior: "PINNED" }, stage);
