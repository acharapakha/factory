import { expect, onTestFinished, test } from "bun:test";
import { Worker } from "node:worker_threads";
import type { HostQuestions } from "@acharapakha/factory-features/session/api";
import { KEY, PROJECT, runnerAnswers } from "./machine.ts";

const identity = {
  logicalTurn: { projectId: PROJECT, assignmentId: "work", logicalTurnSeq: 1 },
  fence: { runId: "run", generation: 1, attemptId: "first" },
};
const turn = { ...identity, startedAtMs: 100, role: "writer" };
const timing = { startMs: 100, endMs: 3000, toolMs: 0, callCount: 0, incomplete: true };
const row = { sequence: 1, elapsedMs: 0, phase: "turn", status: "working", tool: null, call: null, callCount: 0 };

// A model can be quiet for minutes. The worker must keep it visible and still report an interrupted turn.
test("the observer posts a heartbeat in silence and sends timing separately on interruption", async () => {
  const batches: Parameters<NonNullable<HostQuestions["activity"]>>[0][] = [];
  const quiet = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const measured = Promise.withResolvers<unknown>();
  const url = await runnerAnswers([PROJECT], expect.unreachable, async () => expect.unreachable(), {
    async activity(batch) {
      batches.push(batch);
      // Withhold the first reply. Only the observer deadline can release the next post.
      if (batches.length === 1) await quiet.promise;
      if (batches.length === 2) quiet.resolve();
      if (batch.rows.at(-1)?.status === "interrupted") done.resolve();
      return true;
    },
    async timing(sample) {
      measured.resolve(sample);
      return true;
    },
  });
  const worker = new Worker(new URL("../src/bindings/observer.ts", import.meta.url));
  onTestFinished(async () => {
    await worker.terminate();
  });
  worker.postMessage({ url, key: KEY, projectId: PROJECT });
  worker.postMessage({ ...turn, rows: [row] });
  await quiet.promise;
  const end = { ...row, sequence: 2, elapsedMs: 2900, status: "interrupted" };
  worker.postMessage({ ...turn, rows: [end], timing });
  await done.promise;
  expect(await measured.promise).toStrictEqual({ ...identity, ...timing });
  expect<unknown>(batches).toStrictEqual([
    { ...turn, batch: 1, rows: [row] },
    { ...turn, batch: 2, rows: [] },
    { ...turn, batch: 3, rows: [end] },
  ]);
}, 10_000);
