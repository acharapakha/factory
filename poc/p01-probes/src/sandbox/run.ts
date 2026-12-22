// T03 (P16-A1-4): run the probe workflow on the local stack, save its history, then replay it.
// Usage: node src/sandbox/run.ts live      -> runs, prints the report, writes out/t03-history.bin
//        node src/sandbox/run.ts replay    -> replays out/t03-history.bin in a fresh process (live values come from the file)
import { readFileSync, writeFileSync } from "node:fs";
import { Client, Connection } from "@temporalio/client";
import proto from "@temporalio/proto";
const { temporal } = proto;
import { DefaultLogger, type InjectedSinks, NativeConnection, Runtime, Worker } from "@temporalio/worker";
import * as activities from "./activities.ts";
import type { ProbeSinks } from "./workflows.ts";

Runtime.install({ logger: new DefaultLogger("WARN") });
const address = process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233";
const workflowsPath = new URL("./workflows.ts", import.meta.url).pathname;
const historyFile = new URL("../../out/t03-history.bin", import.meta.url).pathname;
const resultFile = new URL("../../out/t03-live-result.json", import.meta.url).pathname;

const seen: string[] = [];
const sinks: InjectedSinks<ProbeSinks> = {
  probe: {
    record: {
      fn: (info, label, json) => {
        seen.push(json);
        console.log(`sink ${label} (isReplaying=${String(info.unsafe.isReplaying)}): ${json}`);
      },
      callDuringReplay: true,
    },
  },
};

const mode = process.argv[2];
if (mode === "live") {
  const connection = await Connection.connect({ address });
  const native = await NativeConnection.connect({ address });
  const client = new Client({ connection, namespace: "default" });
  const taskQueue = `p01-t03-${Date.now().toString(36)}`;
  const worker = await Worker.create({ connection: native, namespace: "default", taskQueue, workflowsPath, activities, sinks });
  const result = await worker.runUntil(async () => {
    const handle = await client.workflow.start("sandboxProbe", { taskQueue, workflowId: taskQueue });
    const r = await handle.result();
    const history = await handle.fetchHistory();
    writeFileSync(historyFile, temporal.api.history.v1.History.encode(history).finish());
    console.log(`workflowId=${taskQueue} history events=${history.events?.length ?? 0}`);
    return r;
  });
  writeFileSync(resultFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await native.close();
  await connection.close();
} else if (mode === "replay") {
  const history = temporal.api.history.v1.History.decode(readFileSync(historyFile));
  const live = JSON.parse(readFileSync(resultFile, "utf8")) as { values: unknown };
  const started = new Date().toISOString();
  await Worker.runReplayHistory({ workflowsPath, sinks, replayName: "p01-t03" }, history);
  console.log(`replay at ${started}: OK (no DeterminismViolationError)`);
  const liveJson = JSON.stringify(live.values);
  const replayJson = seen.at(-1);
  console.log(`live values   : ${liveJson}`);
  console.log(`replay values : ${replayJson}`);
  console.log(`identical: ${liveJson === replayJson}`);
} else {
  throw new Error("usage: run.ts live|replay");
}
