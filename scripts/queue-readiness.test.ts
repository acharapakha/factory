import assert from "node:assert/strict";
import test from "node:test";
import { queueText } from "../apps/cli/src/queue.ts";
import { queueOf } from "../apps/web/src/page/queue-view.ts";
import { validateProjectId } from "../packages/contracts/src/index.ts";
import { evaluateReadiness, type LocalCandidateState } from "../packages/domain/work/src/index.ts";
import { readQueue, withQueueWork } from "../packages/features/intake/src/api/index.ts";

test("the queue, board and terminal agree on order, readiness and what a circle holds up", async () => {
  const raw = await readQueue({
    listQueue: async () => ({
      ok: true,
      value: {
        complete: true,
        backlog: { count: 0, complete: true },
        tickets: [
          { key: "EX-6", priority: 1, dependsOn: [{ key: "EX-3", state: "open" as const }] },
          { key: "EX-5", priority: 0, dependsOn: [{ key: "EX-2", state: "cancelled" as const }] },
          { key: "EX-4", priority: 2, dependsOn: [] },
          { key: "EX-3", priority: 1, dependsOn: [{ key: "EX-2", state: "closed" as const }] },
          { key: "EX-2", priority: 1, dependsOn: [{ key: "EX-3", state: "open" as const }] },
          { key: "EX-1", priority: 1, dependsOn: [] },
        ].map((ticket) => ({
          ...ticket,
          category: "unstarted",
          createdAtMs: 1,
          title: "Work",
          url: "https://linear.app/example",
        })),
      },
    }),
  });
  assert(raw.ok);
  const evaluated = evaluateReadiness({
    local: new Map<string, LocalCandidateState>([["EX-2", "working"]]),
    candidates: raw.value.tickets
      .toReversed()
      .map((ticket) => ({ ...ticket, createdAtMs: Date.parse(ticket.createdAt) })),
  });
  assert(evaluated.ok);
  const list = withQueueWork(raw.value, new Set(["EX-2"]));
  const board = queueOf(list, "linear", true);
  const projectId = "demo";
  assert(validateProjectId(projectId));
  const cli = queueText(
    {
      asking: false,
      projectId,
      source: "linear",
      answer: { at: new Date().toISOString(), list },
    },
    undefined,
    undefined,
  );
  const keys = (state: string) => evaluated.value.filter((ticket) => ticket.state === state).map(({ key }) => key);
  assert.deepEqual(
    board.ready.map(({ key }) => key),
    keys("eligible"),
  );
  assert.deepEqual(
    board.waiting.map(({ key }) => key),
    keys("blocked"),
  );
  assert.equal(board.inProgress, keys("working").length);
  assert.deepEqual(
    board.waiting.map(({ key, circle }) => [key, circle]),
    [
      ["EX-3", ["EX-2", "EX-3"]],
      ["EX-6", []],
      ["EX-5", []],
    ],
  );
  assert.deepEqual(
    board.waiting.map(({ key, circle }) => [key, circle]),
    evaluated.value.filter(({ state }) => state === "blocked").map(({ key, cycle }) => [key, cycle]),
  );
  assert.match(cli, /Already in progress, in the tracker or this factory: 1 \(EX-2\)/);
  assert.deepEqual(
    [...cli.matchAll(/^ {2}(EX-\d+):/gm)].map((match) => match[1]),
    [...keys("eligible"), ...keys("blocked")],
  );
  assert.match(cli, /Waiting for other tickets: 3\n {2}EX-3:/);
});
