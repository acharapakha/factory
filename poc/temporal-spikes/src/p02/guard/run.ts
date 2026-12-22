// P02-T02: run `guarded` on build a, then replay its first run's history on a, b-args and b-child,
// plainly and with the args guard.
import { Worker } from "@temporalio/worker";
import { connect, namespace, runId } from "../../shared.ts";
import { replayWithArgsGuard } from "./check.ts";

const taskQueue = `p02-guard-${runId}`;
const pathOf = (rel: string) => new URL(rel, import.meta.url).pathname;
const { client, native, close } = await connect();

const worker = await Worker.create({
  connection: native,
  namespace,
  taskQueue,
  workflowsPath: pathOf("./wf-a.ts"),
  activities: { step: async (name: string) => `${name}@a` },
});
const running = worker.run();
const id = `p02-guard-${runId}`;
const handle = await client.workflow.start("guarded", { taskQueue, workflowId: id, args: [0] });
console.log("result on build a:", JSON.stringify(await client.workflow.result(id)));
const history = await client.workflow.getHandle(id, handle.firstExecutionRunId).fetchHistory();
console.log(`first run history: ${history.events?.length} events`);
worker.shutdown();
await running;

const firstLine = (e: unknown) => {
  const err = e as Error;
  return `${err.name}: ${err.message.split("\n")[0]}`;
};
for (const build of ["a", "b-args", "b-child"]) {
  const workflowsPath = pathOf(`./wf-${build}.ts`);
  let plain: string;
  try {
    await Worker.runReplayHistory({ workflowsPath }, history, id);
    plain = "OK";
  } catch (e) {
    plain = firstLine(e);
  }
  let guarded: string;
  try {
    const { emitted } = await replayWithArgsGuard(workflowsPath, history, id);
    guarded = `OK (commands seen during replay: ${emitted.map((c) => `${c.kind}:${c.name}#${c.seq ?? "-"}`).join(", ")})`;
  } catch (e) {
    guarded = firstLine(e);
  }
  console.log(`replay a-history on ${build}\n  plain:   ${plain}\n  guarded: ${guarded}`);
}
await close();
