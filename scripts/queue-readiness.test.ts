import { describe, expect, it } from "bun:test";
import { queueText } from "../apps/cli/src/queue.ts";
import { validateProjectId } from "../packages/contracts/src/index.ts";
import {
  type ReadyTicketQuery,
  readQueue,
  selectReadyTicket,
  withQueueWork,
} from "../packages/features/intake/src/api/index.ts";
import { ticketEntry as entry, ticketProject } from "../packages/features/intake/tests/project.ts";

describe("queue readiness", () => {
  // The owner should see the same next ticket that an unattended start will pick.
  it("the terminal and automatic choice agree on order, circles and renamed local work", async () => {
    const { projectId } = ticketProject;
    if (!validateProjectId(projectId)) expect.unreachable();
    const project = { ...ticketProject, projectId };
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
        expect(ids.length, "no blocked ticket should reach the final read").toBe(1);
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
    if (!raw.ok) expect.unreachable();
    const working = new Map([
      ["issue-5", "OLD-5"],
      ["issue-9", "OLD-9"],
    ]);
    const list = withQueueWork(raw.value.list, { working, takenOver: new Map() }, raw.value.ids);
    const ready = ["EX-6", "EX-7", "EX-8"];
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
    expect(cli).toMatch(/Already in progress, in the tracker or this factory: 1 \(EX-5\)/);
    expect(cli).toMatch(/Waiting for other tickets: 4\n {2}EX-1:/);
    expect([...cli.matchAll(/^ {2}(EX-\d+):/gm)].map((match) => match[1])).toStrictEqual([
      ...ready,
      "EX-1",
      "EX-2",
      "EX-3",
      "EX-4",
    ]);

    const local = new Map([...working.keys()].map((id) => [id, "working"] as const));
    for (const key of ready) {
      const choice = await selectReadyTicket({ reader, project, workType: entry, local });
      if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable();
      if (choice.value.key !== key) expect.unreachable();
      local.set(choice.value.ticket.id, "working");
    }
    expect(await selectReadyTicket({ reader, project, workType: entry, local })).toStrictEqual({
      ok: true,
      value: { variant: "none", reason: "no_eligible_candidate" },
    });
  });
});
