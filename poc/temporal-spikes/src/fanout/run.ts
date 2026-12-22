// Item 3: measure history size and latency of a six-task stage, activities vs child workflows.
import { setTimeout as sleep } from "node:timers/promises";
import type { Client } from "@temporalio/client";
import { Worker } from "@temporalio/worker";
import { connect, namespace, runId } from "../shared.ts";

const N = Number(process.env.TASKS ?? 6);
const ITER = Number(process.env.ITER ?? 20);
const taskQueue = `fanout-${runId}`;

async function historyStats(client: Client, workflowId: string): Promise<{ events: number; bytes: number }> {
  const d = await client.workflow.getHandle(workflowId).describe();
  return { events: d.historyLength, bytes: d.historySize ?? 0 };
}

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? Number.NaN;
}

const { client, native, close } = await connect();
const worker = await Worker.create({
  connection: native,
  namespace,
  taskQueue,
  workflowsPath: new URL("./workflows.ts", import.meta.url).pathname,
  activities: {
    task: async (i: number, ms: number) => {
      if (ms > 0) await sleep(ms);
      return `t${i}`;
    },
  },
});
const run = worker.run();

for (const ms of [0, 200]) {
  for (const mode of ["stageActivities", "stageChildren"] as const) {
    // One warm-up run, not counted.
    await client.workflow.execute(mode, { taskQueue, workflowId: `warm-${mode}-${ms}-${runId}`, args: [N, ms] });
    const lat: number[] = [];
    let parent = { events: 0, bytes: 0 };
    let children = { events: 0, bytes: 0 };
    for (let k = 0; k < ITER; k++) {
      const workflowId = `${mode}-${ms}-${k}-${runId}`;
      const t0 = performance.now();
      await client.workflow.execute(mode, { taskQueue, workflowId, args: [N, ms] });
      lat.push(performance.now() - t0);
      if (k === 0) {
        parent = await historyStats(client, workflowId);
        if (mode === "stageChildren") {
          // Children get IDs "<parent run id>-<seq>" by default; list them through the parent's history.
          const hist = await client.workflow.getHandle(workflowId).fetchHistory();
          for (const e of hist.events ?? []) {
            const id = e.childWorkflowExecutionStartedEventAttributes?.workflowExecution?.workflowId;
            if (id) {
              const s = await historyStats(client, id);
              children = { events: children.events + s.events, bytes: children.bytes + s.bytes };
            }
          }
        }
      }
    }
    console.log(
      `${mode.padEnd(16)} tasks=${N} activityMs=${ms} iter=${ITER}`,
      `| parent history: ${parent.events} events, ${parent.bytes} B`,
      mode === "stageChildren" ? `| children total: ${children.events} events, ${children.bytes} B` : "",
      `| latency ms p50=${pct(lat, 50).toFixed(1)} p95=${pct(lat, 95).toFixed(1)} min=${Math.min(...lat).toFixed(1)}`,
    );
  }
}

worker.shutdown();
await run;
await close();
