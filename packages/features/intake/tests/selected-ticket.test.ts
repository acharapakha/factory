import { describe, expect, it } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import type { WorkSourceIssue } from "@acharapakha/factory-ports/work-source";
import { readTicket, selectReadyTicket } from "../src/api/index.ts";
import { ticketProject as project, ticketEntry as workType } from "./project.ts";

describe("selected ticket", () => {
  it("a selection for another project, connector or ticket never reaches the tracker", async () => {
    const projectId = "other";
    if (!validateProjectId(projectId)) expect.unreachable();
    const ticket = {
      projectId: project.projectId,
      connectorInstanceId: project.connectorInstanceId,
      identifier: "EX-2",
      id: "next",
      teamId: "team",
      sourceRevision: "rev",
      blockerIds: [],
      workType: project.workType,
    };
    const reader = { getIssue: async () => expect.unreachable("unexpected tracker read") };
    for (const patch of [{ projectId }, { connectorInstanceId: "other" }, { identifier: "EX-3" }])
      expect(
        await readTicket(reader, project, ticket.identifier, project.workType, { ...ticket, ...patch }),
      ).toStrictEqual({
        ok: false,
        error: "ticket_changed",
      });
  });

  it("the full automatic read must still match the selected ticket and its completed blockers", async () => {
    const edge = {
      id: "edge",
      direction: "inverse",
      type: "blocks",
      issueId: "before",
      relatedIssueId: "next",
    } as const;
    const facts = {
      id: "next",
      identifier: "EX-2",
      teamId: "team",
      category: "unstarted",
      archived: false,
      sourceRevision: "rev",
      relations: [edge],
    } as const;
    const choice = await selectReadyTicket({
      project,
      workType,
      reader: {
        instanceId: "tracker",
        listQueue: async () => ({
          ok: true,
          value: {
            complete: true,
            backlog: { count: 0, complete: true },
            tickets: [
              {
                key: "EX-2",
                sourceId: "next",
                sourceRevision: "rev",
                category: "unstarted",
                priority: 1,
                title: "Title",
                url: "https://tracker.example/EX-2",
                createdAtMs: 1,
                dependsOn: [{ key: "EX-1", sourceId: "before", state: "closed" }],
              },
            ],
          },
        }),
        getIssueFacts: async () => ({
          ok: true,
          value: [facts, { ...facts, id: "before", identifier: "EX-1", category: "completed", relations: [] }],
        }),
      },
    });
    if (!(choice.ok && choice.value.variant === "ready")) expect.unreachable();
    const { ticket } = choice.value;
    expect(ticket.blockerIds).toStrictEqual(["before"]);
    const issue: WorkSourceIssue = {
      ...facts,
      title: "Title",
      description: "Body",
      labelIds: [],
      priority: 1,
      createdAtMs: 1,
      updatedAtMs: 1,
      comments: [],
      state: { id: "todo", teamId: "team", name: "To Do", category: "unstarted" },
      authorship: {
        connectorInstanceId: "tracker",
        objectKind: "issue",
        sourceObjectId: "next",
        sourceRevision: "rev",
        verdict: "unattributed",
      },
    };
    const read = (patch: Partial<WorkSourceIssue>) =>
      readTicket(
        { getIssue: async () => ({ ok: true, value: { ...issue, ...patch } }) },
        project,
        ticket.identifier,
        project.workType,
        ticket,
      );
    if (!(await read({})).ok) expect.unreachable();
    for (const patch of [
      { id: "other" },
      { sourceRevision: "edited" },
      { state: { ...issue.state, category: "started" as const } },
    ])
      expect(await read(patch)).toStrictEqual({ ok: false, error: "ticket_changed" });
    for (const relations of [[], [{ ...edge, type: "unknown" as const }], [{ ...edge, issueId: "other" }]])
      expect(await read({ relations })).toStrictEqual({ ok: false, error: "blocker_unknown" });
  });
});
