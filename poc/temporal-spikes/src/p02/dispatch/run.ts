// P02-T01 V7: is a maximum-attempts-1 activity retried by the server after its worker is SIGKILLed mid-attempt?
// Control: the same with maximum attempts 3. After the kill a fresh worker starts that would complete any retry.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import proto from "@temporalio/proto";
import { connect, runId } from "../../shared.ts";

const { temporal } = proto;
const EventType = temporal.api.enums.v1.EventType;
const taskQueue = `p02-dispatch-${runId}`;
const logFile = `/tmp/p02-v7-${runId}.log`;
const workerPath = new URL("./worker.ts", import.meta.url).pathname;
const { client, close } = await connect();

function startWorker(mode: "hang" | "ok") {
  const p = spawn(process.execPath, [workerPath, taskQueue, logFile, mode], { stdio: ["ignore", "pipe", "inherit"] });
  return new Promise<typeof p>((resolve) =>
    p.stdout.on("data", (d: Buffer) => {
      process.stdout.write(`  [worker] ${d}`);
      if (d.toString().includes("polling")) resolve(p);
    }),
  );
}
const lines = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n") : []);

for (const maximumAttempts of [1, 3]) {
  const id = `p02-v7-max${maximumAttempts}-${runId}`;
  const w1 = await startWorker("hang");
  const t0 = Date.now();
  await client.workflow.start("dispatch", { taskQueue, workflowId: id, args: [maximumAttempts] });
  while (!lines().some((l) => l.startsWith(id))) await sleep(50);
  w1.kill("SIGKILL");
  console.log(`${id}: attempt 1 started; worker pid=${w1.pid} SIGKILLed at +${Date.now() - t0} ms`);
  const w2 = await startWorker("ok");
  const result = await client.workflow.result(id);
  console.log(`${id}: result at +${Date.now() - t0} ms: ${result}`);
  console.log(
    `${id}: activity starts seen by workers:`,
    lines().filter((l) => l.startsWith(id)),
  );
  const history = await client.workflow.getHandle(id).fetchHistory();
  for (const e of history.events ?? []) {
    const t = EventType[e.eventType ?? 0] ?? "";
    if (!t.includes("ACTIVITY_TASK")) continue;
    const extra = e.activityTaskStartedEventAttributes
      ? ` attempt=${e.activityTaskStartedEventAttributes.attempt}`
      : e.activityTaskTimedOutEventAttributes
        ? ` retryState=${temporal.api.enums.v1.RetryState[e.activityTaskTimedOutEventAttributes.retryState ?? 0]}`
        : "";
    console.log(`  history #${e.eventId} ${t}${extra}`);
  }
  w2.kill("SIGTERM");
  await new Promise((r) => w2.once("exit", r));
}
rmSync(logFile, { force: true });
await close();
