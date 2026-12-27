import assert from "node:assert/strict";
import test from "node:test";
import { queueText } from "../apps/cli/src/queue.ts";
import { queueOf } from "../apps/web/src/page/queue-view.ts";
import {
  type ReadyTicketQuery,
  readQueue,
  selectReadyTicket,
  withQueueWork,
} from "../packages/features/intake/src/api/index.ts";
import { ticketEntry as entry, ticketProject as project } from "../packages/features/intake/tests/project.ts";

test("the board, terminal and automatic choice agree on order, circles and renamed local work", async () => {
  const identity = (n: number) => ({ key: `EX-${n}`, sourceId: `issue-${n}` });
  const reader: ReadyTicketQuery["reader"] = {
    instanceId: project.connectorInstanceId,
    listQueue: async () => ({
      ok: true,
      value: {
        complete: true,
        backlog: { count: 0, complete: true },
        tickets: [
          { n: 8, priority: 0, dependsOn: [] },
          { n: 7, priority: 2, dependsOn: [] },
          { n: 6, priority: 1, dependsOn: [] },
          { n: 5, priority: 1, dependsOn: [] },
          { n: 4, priority: 1, dependsOn: [{ ...identity(9), state: "closed" as const }] },
          { n: 3, priority: 1, dependsOn: [{ ...identity(2), state: "open" as const }] },
          { n: 2, priority: 1, dependsOn: [{ ...identity(3), state: "open" as const }] },
          { n: 1, priority: 1, dependsOn: [{ ...identity(2), state: "open" as const }] },
        ].map(({ n, ...ticket }) => ({
          ...identity(n),
          sourceRevision: "rev",
          ...ticket,
          category: "unstarted",
          createdAtMs: 1,
          title: "Work",
          url: "https://linear.app/example",
        })),
      },
    }),
    async getIssueFacts(ids) {
      assert.equal(ids.length, 1, "no blocked ticket should reach the final read");
      return {
        ok: true,
        value: ids.map((id) => ({
          id,
          identifier: id.replace("issue-", "EX-"),
          teamId: "team",
          category: "unstarted",
          sourceRevision: "rev",
          archived: false,
          relations: [],
        })),
      };
    },
  };
  const raw = await readQueue(reader);
  assert(raw.ok);
  const working = new Map([
    ["issue-5", "OLD-5"],
    ["issue-9", "OLD-9"],
  ]);
  const list = withQueueWork(raw.value.list, working, raw.value.ids);
  const board = queueOf(list, "linear", true);
  const ready = board.ready.map(({ key }) => key);
  assert.deepEqual(ready, ["EX-6", "EX-7", "EX-8"]);
  assert.deepEqual(
    board.waiting.map(({ key, circle }) => [key, circle]),
    [
      ["EX-1", []],
      ["EX-2", ["EX-2", "EX-3"]],
      ["EX-3", ["EX-2", "EX-3"]],
      ["EX-4", []],
    ],
  );
  const cli = queueText(
    {
      asking: false,
      projectId: project.projectId,
      source: "linear",
      answer: { at: new Date().toISOString(), list },
    },
    undefined,
    undefined,
  );
  assert.match(cli, /Already in progress, in the tracker or this factory: 1 \(EX-5\)/);
  assert.match(cli, /Waiting for other tickets: 4\n {2}EX-1:/);
  assert.deepEqual(
    [...cli.matchAll(/^ {2}(EX-\d+):/gm)].map((match) => match[1]),
    [...ready, ...board.waiting.map(({ key }) => key)],
  );

  const local = new Map([...working.keys()].map((id) => [id, "working"] as const));
  for (const key of ready) {
    const choice = await selectReadyTicket({ reader, project, workType: entry, local });
    assert(choice.ok && choice.value.variant === "ready");
    assert.equal(choice.value.key, key);
    local.set(choice.value.ticket.id, "working");
  }
  assert.deepEqual(await selectReadyTicket({ reader, project, workType: entry, local }), {
    ok: true,
    value: { variant: "none", reason: "no_eligible_candidate" },
  });
});
