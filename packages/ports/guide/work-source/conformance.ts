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
const CATEGORIES = ["triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate"] as const;

export const open: OpenWorkSource = async () => {
  const teams = ["team-1", "team-2", "team-other"];
  const tickets = new Map<string, Ticket>();
  const notes: Note[] = [];
  const links: Link[] = [];
  const live = new Map<string, Team>();
  const states: State[] = teams.flatMap((teamId) =>
    CATEGORIES.map((category) => ({ id: `${teamId}-${category}`, teamId, name: category, category })),
  );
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
    me: () => read(() => ({ workspaceId: "org-1", actorId: "app-factory" })),
    team: (teamId) =>
      read(() => {
        const team = live.get(teamId) ?? {
          visibility: "private",
          memberAccountIds: [],
          hasGuests: false,
          integrations: [],
        };
        return { ...team, truncated: fault === "truncated" };
      }),
    states: (teamId) => read(() => states.filter((state) => state.teamId === teamId)),
    tickets: () => read(() => [...tickets.values()]),
    notes: () => read(() => [...notes]),
    links: () => read(() => [...links]),
    create: ({ teamId, ...fields }) =>
      write(() =>
        put({
          stateId: `${teamId}-unstarted`,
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
    addNote: (ticketId, body) =>
      write(() => {
        const now = Date.now();
        const note = {
          id: next("note"),
          ticketId,
          body,
          createdAtMs: now,
          updatedAtMs: now,
          editedAtMs: null,
          revision: next("rev"),
          author: APP,
        };
        notes.push(note);
        return note;
      }),
  };

  const harness: ConformanceWorkSource = {
    source: connect(api, { instanceId: "example-1", allowedTeamIds: ["team-1", "team-2"] }),
    instanceId: "example-1",
    organizationId: "org-1",
    otherOrganizationId: "org-2",
    inScopeTeamId: "team-1",
    secondInScopeTeamId: "team-2",
    outOfScopeTeamId: "team-other",
    workflowStateIdsByCategory: Object.fromEntries(
      CATEGORIES.map((category) => [category, `team-1-${category}`]),
    ) as ConformanceWorkSource["workflowStateIdsByCategory"],
    mutationDispatchCount: () => writes,
    seedIssue: async ({ description, stateId, milestoneId: _, updatedAtMs = Date.now(), ...input }) => {
      const ticket = put({
        labelIds: [],
        priority: 0,
        archived: false,
        createdAtMs: updatedAtMs,
        ...input,
        id: input.id ?? next("ticket"),
        key: next("KEY"),
        body: description,
        stateId: stateId ?? `${input.teamId}-unstarted`,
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
    seedUnknownWorkflowState: async (teamId, category) => {
      states.push({ id: next("state"), teamId, name: category, category });
    },
    setTeamLiveState: async (teamId, state) => {
      live.set(teamId, state);
    },
    setFault: (mode) => {
      fault = mode;
    },
    dispose: async () => {},
  };
  return harness;
};
