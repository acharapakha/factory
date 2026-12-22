// Item 3: one stage with six tasks, as six activities or as six child workflows.
import { executeChild, proxyActivities } from "@temporalio/workflow";

const { task } = proxyActivities<{ task(i: number, ms: number): Promise<string> }>({ startToCloseTimeout: "30s" });

export async function stageActivities(n: number, ms: number): Promise<string[]> {
  return Promise.all(Array.from({ length: n }, (_, i) => task(i, ms)));
}

// A child per task, as A2 O-3 asks; each child runs the same activity.
export async function taskChild(i: number, ms: number): Promise<string> {
  return task(i, ms);
}

export async function stageChildren(n: number, ms: number): Promise<string[]> {
  return Promise.all(Array.from({ length: n }, (_, i) => executeChild(taskChild, { args: [i, ms] })));
}
