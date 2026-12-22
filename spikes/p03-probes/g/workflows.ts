// Probe (g): can workflow A send an Update to workflow B in TS SDK 1.28?
import {
  condition,
  defineSignal,
  defineUpdate,
  getExternalWorkflowHandle,
  proxyActivities,
  setHandler,
} from "@temporalio/workflow";
import type { Activities } from "./activities.ts";

export const bump = defineUpdate<number, [number]>("bump");
export const poke = defineSignal<[number]>("poke");
export const done = defineSignal("done");

// Target: accepts an Update and a Signal, finishes on `done`.
export async function target(): Promise<number> {
  let total = 0;
  let finished = false;
  setHandler(bump, (n: number) => {
    total += n;
    return total;
  });
  setHandler(poke, (n: number) => {
    total += n;
  });
  setHandler(done, () => {
    finished = true;
  });
  await condition(() => finished);
  return total;
}

const { updateOther } = proxyActivities<Activities>({ startToCloseTimeout: "10s" });

// Sender: tries each route and reports what happened.
export async function sender(targetId: string): Promise<string[]> {
  const report: string[] = [];
  const handle = getExternalWorkflowHandle(targetId);
  const methods = Object.keys(handle).concat(Object.getOwnPropertyNames(Object.getPrototypeOf(handle)));
  report.push(`external handle members: ${[...new Set(methods)].sort().join(",")}`);
  const maybe = handle as unknown as Record<string, unknown>;
  for (const name of ["executeUpdate", "startUpdate", "update"]) {
    report.push(`${name}: ${typeof maybe[name]}`);
  }
  await handle.signal(poke, 10);
  report.push("signal poke(10): sent");
  const viaActivity = await updateOther(targetId, 5);
  report.push(`update bump(5) via activity + client: returned ${viaActivity}`);
  await handle.signal(done);
  return report;
}
