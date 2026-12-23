// The item start as intake builds it: one ticket from a stand-in tracker, with the work type the ticket pack ships.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import type { ProjectId } from "@acharapakha/factory-contracts/kernel";
import { buildWorkItemStart, readTicket } from "@acharapakha/factory-features/intake/api";
import type { WorkItemStart } from "@acharapakha/factory-features/pipeline/workflows";
import { parse } from "yaml";
import { PROFILE } from "./run-stand-ins.ts";

export async function startFromTicket(projectId: ProjectId): Promise<WorkItemStart> {
  const file = new URL("../../../../packages/packs/pack-ticket/work-types/ticket-first.yaml", import.meta.url);
  const entry: unknown = parse(readFileSync(file, "utf8"));
  assert.ok(validateWorkTypePackEntry(entry));
  const project = {
    projectId,
    connectorInstanceId: "tickets-1",
    allowedTeamIds: ["team-1"],
    provider: "claude" as const,
    profileId: PROFILE,
    workType: entry.definition.typeId,
    riskRef: "risk-1",
    confidenceThreshold: 1,
    observeWindowMs: 60 * 60 * 1000,
    values: { "item.history_soft_limit": 10_000 },
  };
  const authorship = {
    connectorInstanceId: "tickets-1",
    sourceObjectId: "ticket-1",
    sourceRevision: "rev-1",
    objectKind: "issue" as const,
    verdict: "unattributed" as const,
  };
  const reader: Parameters<typeof readTicket>[0] = {
    getIssue: async () => ({
      ok: true,
      value: {
        id: "ticket-1",
        identifier: "EX-1",
        teamId: "team-1",
        title: "Title",
        description: "Body",
        state: { id: "todo", teamId: "team-1", name: "Todo", category: "unstarted" },
        labelIds: [],
        priority: 0,
        archived: false,
        createdAtMs: 1,
        updatedAtMs: 1,
        sourceRevision: "rev-1",
        authorship,
        comments: [],
        relations: [],
      },
    }),
  };
  const ticket = await readTicket(reader, project, "EX-1");
  assert.ok(ticket.ok, JSON.stringify(ticket));
  assert.equal(ticket.value.objective.labels.untrusted, true);
  const start = buildWorkItemStart(project, entry, ticket.value);
  assert.ok(start.ok, JSON.stringify(start));
  return start.value;
}
