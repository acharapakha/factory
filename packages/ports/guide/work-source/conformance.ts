// A stand-in for the tool, made from the description of its API, and `open` for the suite. It keeps everything
// in memory and fails the way the tool does. Nothing here reaches the real tool.

import type {
  ConformanceSeedAuthor,
  ConformanceWorkSource,
  OpenWorkSource,
  WorkSourceFaultMode,
} from "@acharapakha/factory-ports/work-source/conformance";
import { connect, type Link, type Note, type State, type Team, type Ticket, type TrackerApi } from "./index.ts";

const STATUS: Partial<Record<WorkSourceFaultMode, number>> = {
  unavailable: 503,
  rate_limited: 429,
  partial_error: 502,
  unauthenticated: 401,
};
const APP: ConformanceSeedAuthor = { accountId: "app-factory", actorKind: "app" };
const STATES = [
  { id: "open", category: "unstarted" },
  { id: "done", category: "completed" },
  { id: "backlog", category: "backlog" },
  { id: "cancelled", category: "canceled" },
] as const;

export const open = (async (_canaries: Parameters<OpenWorkSource>[0]) => {
  const teams = ["team-1", "team-2", "team-other"];
  const tickets = new Map<string, Ticket>();
  const notes: Note[] = [];
  const links: Link[] = [];
  const live = new Map<string, Team>();
  const states: State[] = teams.flatMap((teamId) => STATES.map((state) => ({ ...state, teamId, name: state.id })));
  let fault: WorkSourceFaultMode | null = null;
  let writes = 0;
  let count = 0;
  const next = (prefix: string) => `${prefix}-${++count}`;

  const refuse = () => {
    const status = fault && STATUS[fault];
    if (status) throw Object.assign(new Error("request failed"), { status });
  };
  const read = async <T>(value: () => T) => {
    refuse();
    return value();
  };
  /** A reply can be lost after the tool has done the write. */
  const write = async <T>(commit: () => T) => {
    refuse();
    const done = commit();
    writes += 1;
    if (fault === "post_commit_ambiguous") throw new Error("the reply was lost");
    return done;
  };
  const put = (ticket: Ticket) => {
    tickets.set(ticket.id, ticket);
    return ticket;
  };

  const api: TrackerApi = {
    me: () => read(() => ({ workspaceId: "org-1", actorId: "signed-in-person" })),
    team: (teamId) =>
      read(() => {
        const team = live.get(teamId) ?? {};
        return { ...team, truncated: fault === "truncated" };
      }),
    states: (teamId) => read(() => states.filter((state) => state.teamId === teamId)),
    tickets: () => read(() => [...tickets.values()]),
    issueFacts: (ids) =>
      read(() =>
        ids.flatMap((id) => {
          const ticket = tickets.get(id);
          if (!ticket) return [];
          const { key, teamId, archived, revision } = ticket;
          return [
            {
              ticket: { id, key, teamId, archived, revision },
              state: states.find((state) => state.teamId === teamId && state.id === ticket.stateId),
              links: links.filter((link) => link.from === id || link.to === id),
            },
          ];
        }),
      ),
    notes: () => read(() => [...notes]),
    links: () => read(() => [...links]),
    create: ({ teamId, ...fields }) =>
      write(() =>
        put({
          stateId: "open",
          labelIds: [],
          priority: 0,
          ...fields,
          id: next("ticket"),
          key: next("KEY"),
          teamId,
          archived: false,
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          revision: next("rev"),
          author: APP,
        }),
      ),
    update: (id, patch) =>
      write(() => {
        const ticket = tickets.get(id);
        if (!ticket) throw new Error("no such ticket");
        return put({ ...ticket, ...patch, updatedAtMs: Date.now(), revision: next("rev"), author: APP });
      }),
  };

  const harness = {
    source: connect(api, { instanceId: "example-1", allowedTeamIds: ["team-1", "team-2"] }),
    instanceId: "example-1",
    organizationId: "org-1",
    otherOrganizationId: "org-2",
    inScopeTeamId: "team-1",
    secondInScopeTeamId: "team-2",
    outOfScopeTeamId: "team-other",
    // The connector returns native states, no verified author, unknown disclosure facts and no queue label names.
    gaps: {
      workflowStates: STATES,
      revisionAuthor: true,
      teamVisibility: true,
      audience: true,
      queueLabelNames: true,
    },
    workflowStateIdsByCategory: { unstarted: "open", completed: "done", backlog: "backlog", canceled: "cancelled" },
    mutationDispatchCount: () => writes,
    seedIssue: async ({
      description,
      stateId,
      milestoneId: _,
      projectArchived,
      updatedAtMs = Date.now(),
      ...input
    }) => {
      const ticket = put({
        labelIds: [],
        priority: 0,
        createdAtMs: updatedAtMs,
        ...input,
        archived: projectArchived === true || input.archived === true,
        id: input.id ?? next("ticket"),
        key: next("KEY"),
        body: description,
        stateId: stateId ?? "open",
        updatedAtMs,
        revision: next("rev"),
      });
      return { id: ticket.id, identifier: ticket.key };
    },
    seedComment: async ({ issueId, updatedAtMs = Date.now(), ...input }) => {
      const id = input.id ?? next("note");
      notes.push({
        createdAtMs: updatedAtMs,
        editedAtMs: null,
        ...input,
        id,
        ticketId: issueId,
        updatedAtMs,
        revision: next("rev"),
      });
      return { id };
    },
    seedRelation: async ({ issueId, relatedIssueId, type }) => {
      const id = next("link");
      links.push({ id, from: issueId, to: relatedIssueId, type });
      return { id };
    },
    setTeamLiveState: async (teamId) => {
      // The service exposes neither visibility nor membership.
      live.set(teamId, {});
    },
    setFault: (mode) => {
      fault = mode;
    },
    dispose: async () => {},
  } satisfies ConformanceWorkSource;
  return harness;
}) satisfies OpenWorkSource;
