// The smallest work-source connector that passes the suite: it only polls, and has no webhooks, milestones,
// client IDs, proven authors or writing of relations. `TrackerApi` describes the example HTTP service.
// Take only types from the factory: a folder of your own can't import its code.

import type {
  ObjectAuthorshipEvidence,
  PollCursor,
  QueueDependencyState,
  RenderedWorkSourcePayload,
  UnattributedAuthorshipReason,
  WorkflowStateCategory,
  WorkSource,
  WorkSourceComment,
  WorkSourceConnector,
  WorkSourceEffectClass,
  WorkSourceError,
  WorkSourceIntegrationSnapshot,
  WorkSourceIssue,
  WorkSourceLiveFacts,
  WorkSourceProbeResult,
  WorkSourceRelationType,
  WorkSourceRenderPayload,
  WorkSourceResult,
} from "@acharapakha/factory-ports/work-source";

export interface Author {
  readonly accountId: string | null;
  readonly actorKind: "human" | "bot" | "app" | "unknown";
  readonly groupedHistory?: boolean;
  readonly historyTruncated?: boolean;
  readonly via?: string;
  readonly onBehalfOf?: string;
}

export interface Ticket {
  readonly id: string;
  readonly key: string;
  readonly teamId: string;
  readonly title: string;
  readonly body: string;
  readonly stateId: string;
  readonly labelIds: readonly string[];
  readonly priority: number;
  readonly archived: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly revision: string;
  readonly author?: Author | undefined;
}

export interface Note {
  readonly id: string;
  readonly ticketId: string;
  readonly body: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly editedAtMs: number | null;
  readonly revision: string;
  readonly author?: Author | undefined;
}

export interface Link {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly type: WorkSourceRelationType;
}

export interface Team {
  readonly visibility: "private" | "workspace";
  readonly memberAccountIds: readonly string[];
  readonly hasGuests: boolean;
  readonly integrations: readonly WorkSourceIntegrationSnapshot[];
  /** The tool cut its lists of members or integrations. */
  readonly truncated?: boolean;
}

export interface State {
  readonly id: string;
  readonly teamId: string;
  readonly name: string;
  readonly category: string;
}

export type Patch = Partial<Pick<Ticket, "title" | "body" | "stateId" | "labelIds" | "priority">>;

/** The tool. A failed call throws an error with the HTTP `status`, or none if the reply was lost. */
export interface TrackerApi {
  me(): Promise<{ readonly workspaceId: string; readonly actorId: string }>;
  team(teamId: string): Promise<Team>;
  states(teamId: string): Promise<readonly State[]>;
  tickets(): Promise<readonly Ticket[]>;
  notes(): Promise<readonly Note[]>;
  links(): Promise<readonly Link[]>;
  create(ticket: Patch & { readonly teamId: string; readonly title: string; readonly body: string }): Promise<Ticket>;
  update(id: string, patch: Patch): Promise<Ticket>;
  addNote(ticketId: string, body: string): Promise<Note>;
}

const TRACKER_URL = "https://tracker.example";

function requests(secret: (name: string) => Promise<string>) {
  return async function request<T>(path: string, method = "GET", body?: object): Promise<T> {
    const response = await fetch(`${TRACKER_URL}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${await secret("token")}`,
        "Content-Type": "application/json",
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw Object.assign(new Error("The tracker refused the request."), { status: response.status });
    return (await response.json()) as T;
  };
}

export const connector: WorkSourceConnector = {
  id: "connector-example",
  title: "Example tracker",
  async find(query, { secret }) {
    try {
      // This example endpoint returns the whole list visible to the login.
      const { workspaceId, teams } = await requests(secret)<{
        workspaceId: string;
        teams: Array<{ id: string; key: string; name: string }>;
      }>("/teams");
      const normalized = (text: string) => text.normalize("NFC").toLowerCase();
      const wanted = normalized(query);
      const exact = teams.filter(({ key, name }) => [key, name].some((text) => normalized(text) === wanted));
      const [team] = exact;
      if (team && exact.length === 1) {
        return {
          ok: true,
          team,
          settings: {
            connector: this.id,
            connectorInstanceId: `example:${workspaceId}`,
            allowedTeamIds: [team.id],
          },
        };
      }
      const similar = teams.filter(({ key, name }) => [key, name].some((text) => normalized(text).includes(wanted)));
      return {
        ok: false,
        code: exact.length ? "team_ambiguous" : "team_not_found",
        matches: (exact.length ? exact : similar).map(({ key, name }) => ({ key, name })),
      };
    } catch {
      return { ok: false, code: "linear_login" };
    }
  },
  open({ connectorInstanceId, allowedTeamIds, secret }) {
    const request = requests(secret);
    const api: TrackerApi = {
      me: () => request("/me"),
      team: (id) => request(`/team?id=${encodeURIComponent(id)}`),
      states: (id) => request(`/states?teamId=${encodeURIComponent(id)}`),
      tickets: () => request("/tickets"),
      notes: () => request("/notes"),
      links: () => request("/links"),
      create: (ticket) => request("/tickets", "POST", ticket),
      update: (id, patch) => request(`/tickets?id=${encodeURIComponent(id)}`, "PATCH", patch),
      addNote: (ticketId, body) => request("/notes", "POST", { ticketId, body }),
    };
    return connect(api, { instanceId: connectorInstanceId, allowedTeamIds });
  },
};

const KINDS: Readonly<Record<WorkSourceEffectClass, WorkSourceRenderPayload["kind"]>> = {
  work_source_create_issue: "create_issue",
  work_source_update_issue: "update_issue",
  work_source_update_status: "update_status",
  work_source_comment: "comment",
  work_source_create_relation: "create_relation",
};
const CATEGORIES: readonly string[] = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
  "duplicate",
] satisfies WorkflowStateCategory[];
const MARKER_KEY = /^[A-Za-z0-9._:-]{1,128}$/;
const LINK = /\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>()[\]]+/gi;
const PAGE = 50;
const OVERLAP_MS = 5_000;

const ok = <T>(value: T): WorkSourceResult<T> => ({ ok: true, value });
const fail = <T = never>(error: WorkSourceError): WorkSourceResult<T> => ({ ok: false, error });
const invalid = (field: string, reason: string) => fail({ kind: "invalid_input", field, reason });
const unsafe = (reason: string) => fail({ kind: "unsafe_content", reason });
const missing = (resource: "issue" | "team", id: string) => fail({ kind: "not_found", resource, id });
const unsupported = (capability: string) =>
  fail({ kind: "unsupported", capability, reason: `${capability} are not supported` });

/** Errors never carry what the tool said: it can hold the login. */
function failure(cause: unknown, write?: string): WorkSourceError {
  const status = (cause as { status?: number }).status;
  if (status === 401) return { kind: "unauthenticated", reason: "the tracker refused the login" };
  if (status === 429) return { kind: "rate_limited", retryAfterMs: 60_000 };
  // A failed write may have arrived. Only a probe can tell.
  if (write) return { kind: "ambiguous_uncertain", operation: write, reason: "the write may have arrived" };
  return { kind: "unavailable", statusCode: status ?? null, reason: "the tracker did not answer" };
}

async function attempt<T>(body: () => Promise<WorkSourceResult<T>>, write?: string): Promise<WorkSourceResult<T>> {
  try {
    return await body();
  } catch (cause) {
    return fail(failure(cause, write));
  }
}

const marked = (text: string, key: string) =>
  text.includes(`<!-- factory:key=${key} -->`) || text.includes(`[factory:key=${key}]`);

/** All fields in one fixed order, so that the digest of an approval binds each of them. */
const encode = (fields: WorkSourceRenderPayload) =>
  new TextEncoder().encode(JSON.stringify(fields, Object.keys(fields).sort()));

/** The user approves an effect on one target. Fields that name another one must never be written. */
const isFor = (
  { effectClass, targetRef }: Pick<RenderedWorkSourcePayload, "effectClass" | "targetRef">,
  fields: WorkSourceRenderPayload,
) =>
  fields.kind === KINDS[effectClass] && targetRef === (fields.kind === "create_issue" ? fields.teamId : fields.issueId);

/** A copy of the fields to write, only if they are the approved ones. Use nothing else of `rendered` for a write. */
function sent<K extends WorkSourceRenderPayload["kind"]>(rendered: RenderedWorkSourcePayload, k: K) {
  // Copied before the check: the caller can still change its own object while a lookup is under way.
  const fields = structuredClone(rendered.renderedFields);
  return fields.kind === k && isFor(rendered, fields) && Buffer.from(encode(fields)).equals(rendered.bytes)
    ? (fields as Extract<WorkSourceRenderPayload, { kind: K }>)
    : undefined;
}

export function connect(
  api: TrackerApi,
  { instanceId, allowedTeamIds }: { readonly instanceId: string; readonly allowedTeamIds: readonly string[] },
): WorkSource {
  const allowed = new Set(allowedTeamIds);
  const visible = async () => (await api.tickets()).filter((ticket) => allowed.has(ticket.teamId));
  const find = async (id: string) => (await visible()).find((ticket) => ticket.id === id);
  const stateOf = async ({ teamId, stateId }: Ticket) =>
    (await api.states(teamId)).find((state) => state.id === stateId);

  function authorship(
    objectKind: "issue" | "comment",
    { id, revision, author }: Ticket | Note,
    editedAtMs: number | null = null,
  ): ObjectAuthorshipEvidence {
    let reason: UnattributedAuthorshipReason | undefined;
    if (editedAtMs !== null) reason = "comment_edited";
    else if (author?.groupedHistory) reason = "grouped_history";
    else if (author?.historyTruncated) reason = "history_truncated";
    else if (author && (author.accountId === null || author.actorKind === "unknown")) reason = "missing_actor";
    else if (author?.actorKind !== "human" || author.via || author.onBehalfOf) reason = "bot_or_delegated";
    return {
      connectorInstanceId: instanceId,
      sourceObjectId: id,
      objectKind,
      sourceRevision: revision,
      verdict: "unattributed",
      ...(reason && { unattributedReason: reason }),
    };
  }

  const comment = (note: Note): WorkSourceComment => ({
    id: note.id,
    issueId: note.ticketId,
    body: note.body,
    createdAtMs: note.createdAtMs,
    updatedAtMs: note.updatedAtMs,
    editedAtMs: note.editedAtMs,
    sourceRevision: note.revision,
    authorship: authorship("comment", note, note.editedAtMs),
  });

  async function issue(ticket: Ticket): Promise<WorkSourceIssue> {
    const state = await stateOf(ticket);
    if (!state) throw new Error("unknown state");
    const notes = (await api.notes()).filter((note) => note.ticketId === ticket.id);
    const links = (await api.links()).filter((link) => link.from === ticket.id || link.to === ticket.id);
    return {
      id: ticket.id,
      identifier: ticket.key,
      teamId: ticket.teamId,
      title: ticket.title,
      description: ticket.body,
      state: {
        id: state.id,
        teamId: state.teamId,
        name: state.name,
        category: state.category as WorkflowStateCategory,
      },
      labelIds: ticket.labelIds,
      priority: ticket.priority,
      archived: ticket.archived,
      createdAtMs: ticket.createdAtMs,
      updatedAtMs: ticket.updatedAtMs,
      sourceRevision: ticket.revision,
      authorship: authorship("issue", ticket),
      comments: notes.map(comment),
      relations: links.map(({ id, from, to, type }) => ({
        id,
        direction: from === ticket.id ? "forward" : "inverse",
        type,
        issueId: from,
        relatedIssueId: to,
      })),
    };
  }

  const receipt = ({ id, key, teamId, revision, updatedAtMs }: Ticket) =>
    ok({ issueId: id, identifier: key, teamId, sourceRevision: revision, updatedAtMs });
  const noteReceipt = ({ id, ticketId, revision, updatedAtMs }: Note) =>
    ok({ commentId: id, issueId: ticketId, sourceRevision: revision, updatedAtMs });

  return {
    capabilities: () => ({
      port: "work-source",
      connector: "connector-example",
      webhooks: false,
      polling: true,
      clientSuppliedIds: false,
      perRevisionAuthor: false,
      blockingRelations: false,
      milestones: false,
    }),

    effectDeclarations: () =>
      (
        [
          ["work_source_create_issue", "find_issue_by_external_key"],
          ["work_source_update_issue", "read_issue_state"],
          ["work_source_update_status", "read_issue_state"],
          ["work_source_comment", "find_comment_by_marker"],
          ["work_source_create_relation", "find_blocking_relation"],
        ] as const
      ).map(([effectClass, probe]) => ({
        effectClass,
        reach_floor: "project_inert",
        shipping: false,
        caller_controlled:
          effectClass === "work_source_comment"
            ? ["body"]
            : effectClass === "work_source_create_issue" || effectClass === "work_source_update_issue"
              ? ["title", "description", "labels", "milestone", "priority"]
              : [],
        live_facts: ["audience", "integrations"],
        triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
        probe,
        absenceAuthoritativeAfter: "never",
        tier: effectClass === "work_source_update_status" ? "T0" : "T1",
      })),

    health: async () => {
      try {
        const { workspaceId, actorId } = await api.me();
        return { status: "ok", workspaceId, actorId, actorKind: "app" };
      } catch (cause) {
        return { status: "unavailable", reason: failure(cause).kind };
      }
    },

    // Text that is untrusted and sensitive could carry a secret out through a link, an image or HTML.
    render: (destination, payload, labels) => {
      if (!isFor(destination, payload)) return invalid("payload", "it is for another effect or target");
      const fields: Record<string, unknown> = { ...payload };
      const markerKey = "markerKey" in payload ? payload.markerKey : undefined;
      if (markerKey !== undefined && !MARKER_KEY.test(markerKey)) return invalid("markerKey", "not a marker key");
      const names = (["title", "description", "body"] as const).filter((name) => fields[name] !== undefined);
      for (const name of names) fields[name] = String(fields[name]).replaceAll("\r\n", "\n");
      if (names.some((name) => /factory:key=/i.test(String(fields[name]))))
        return unsafe("the text holds a factory marker");

      const trusted = (link: string) => {
        const url = URL.parse(link);
        return url?.protocol === "https:" && !!destination.allowedLinkHosts?.includes(url.hostname);
      };
      const risky = (text: string) =>
        /[^\P{Cc}\n\t]|<|!\[|\]:|\]\((?!https:\/\/)/u.test(text) ||
        (text.match(LINK) ?? []).some((link) => !trusted(link));
      let format = destination.format ?? "markdown";
      let downgradedToPlain = false;
      if (labels.untrusted && labels.sensitive && names.some((name) => risky(String(fields[name])))) {
        if (!destination.allowPlainFallback) return unsafe("the text holds a link, an image or HTML");
        [format, downgradedToPlain] = ["plain", true];
        for (const name of names) {
          const text = String(fields[name])
            .replace(name === "title" ? /<[^>]*>|\p{Cc}/gu : /[^\P{Cc}\n\t]/gu, " ")
            .replace(LINK, (link) => (trusted(link) ? link : ""))
            .replace(/[<>[\]]/g, "");
          fields[name] = name === "title" ? text.replace(/\s+/g, " ").trim() : text;
        }
        if (fields.title === "") return unsafe("nothing is left of the title");
      }

      const text = payload.kind === "comment" ? "body" : "description";
      if (markerKey !== undefined && fields[text] !== undefined) {
        const marker = format === "plain" ? `[factory:key=${markerKey}]` : `<!-- factory:key=${markerKey} -->`;
        fields[text] = `${fields[text]}\n\n${marker}`;
      }
      if (Array.isArray(fields.labelIds)) fields.labelIds = [...fields.labelIds].sort();
      const renderedFields = fields as unknown as WorkSourceRenderPayload;
      return ok({
        effectClass: destination.effectClass,
        targetRef: destination.targetRef,
        renderedFields,
        bytes: encode(renderedFields),
        format,
        downgradedToPlain,
      });
    },

    liveFacts: (target) =>
      attempt<WorkSourceLiveFacts>(async () => {
        const teamId = target.kind === "team" ? target.teamId : (await find(target.issueId))?.teamId;
        if (teamId === undefined || !allowed.has(teamId)) return missing("team", teamId ?? "");
        const checkedAtMs = Date.now();
        const unknown = "unknown" as const;
        try {
          const { visibility, memberAccountIds, hasGuests, integrations, truncated } = await api.team(teamId);
          return ok({
            teamVisibility: visibility,
            audience: truncated ? unknown : { memberAccountIds, hasGuests },
            integrations: truncated ? unknown : integrations,
            checkedAtMs,
          });
        } catch {
          return ok({ teamVisibility: unknown, audience: unknown, integrations: unknown, checkedAtMs });
        }
      }),

    getIssue: (ref) =>
      attempt(async () => {
        const ticket = (await visible()).find((one) =>
          ref.kind === "id" ? one.id === ref.id : one.key === ref.identifier,
        );
        return ticket ? ok(await issue(ticket)) : missing("issue", ref.kind === "id" ? ref.id : ref.identifier);
      }),

    listIssues: ({ markerPrefix, teamIds, stateIds, includeArchived, limit = PAGE, after }) =>
      attempt(async () => {
        const all = (await visible()).filter(
          (ticket) =>
            (!markerPrefix || ticket.body.includes(`factory:key=${markerPrefix}`)) &&
            (!teamIds || teamIds.includes(ticket.teamId)) &&
            (!stateIds || stateIds.includes(ticket.stateId)) &&
            (includeArchived || !ticket.archived),
        );
        const start = Number(after ?? 0);
        const end = start + Math.min(limit, PAGE);
        const issues = await Promise.all(all.slice(start, end).map(issue));
        return ok({ issues, endCursor: String(end), hasNextPage: end < all.length });
      }),

    listQueue: () =>
      attempt(async () => {
        const all = await api.tickets();
        const links = await api.links();
        const dependency = async (id: string) => {
          const blocker = all.find((ticket) => ticket.id === id);
          const category = blocker && (await stateOf(blocker))?.category;
          const state: QueueDependencyState =
            category === "completed"
              ? "closed"
              : category === "canceled"
                ? "cancelled"
                : category === undefined || category === "duplicate" || !CATEGORIES.includes(category)
                  ? "unknown"
                  : "open";
          return { key: blocker?.key ?? id, state };
        };
        const tickets = [];
        let backlog = 0;
        for (const ticket of all.filter((one) => allowed.has(one.teamId) && !one.archived)) {
          const category = (await stateOf(ticket))?.category;
          if (category === "triage" || category === "backlog") backlog += 1;
          if (category !== "unstarted" && category !== "started") continue;
          const blockers = links.filter((link) => link.type === "blocks" && link.to === ticket.id);
          tickets.push({
            key: ticket.key,
            title: ticket.title,
            url: `${TRACKER_URL}/${encodeURIComponent(ticket.key)}`,
            category: category as "unstarted" | "started",
            priority: ticket.priority,
            createdAtMs: ticket.createdAtMs,
            dependsOn: await Promise.all(blockers.map((link) => dependency(link.from))),
          });
        }
        return ok({ tickets, complete: true, backlog: { count: backlog, complete: true } });
      }),

    listWorkflowStates: (teamId) =>
      attempt(async () => {
        if (!allowed.has(teamId)) return missing("team", teamId);
        const states = await api.states(teamId);
        if (states.some((state) => !CATEGORIES.includes(state.category)))
          return fail({ kind: "malformed_payload", reason: "unknown state category" });
        return ok(states.map((state) => ({ ...state, category: state.category as WorkflowStateCategory })));
      }),

    authenticateWebhook: async () => unsupported("webhooks"),
    resolveWebhookScope: async () => unsupported("webhooks"),

    pollChanges: (cursor: PollCursor) =>
      attempt(async () => {
        const tickets = await visible();
        const teams = new Map(tickets.map((ticket) => [ticket.id, ticket.teamId]));
        const notes = (await api.notes()).filter((note) => teams.has(note.ticketId));
        // A window ends at the newest change there is, by the clock of the tool.
        const window = cursor.inProgress ?? {
          windowStartMs: cursor.watermarkMs - OVERLAP_MS,
          windowEndMs: [...tickets, ...notes].reduce((end, one) => Math.max(end, one.updatedAtMs), cursor.watermarkMs),
          phase: "issues" as const,
          endCursor: null,
        };
        const [time = "0", last = ""] = window.endCursor?.split(/:(.*)/) ?? [];
        // The next page starts after the last one seen, not at a count: changes don't move it.
        const page = <T extends { readonly id: string; readonly updatedAtMs: number }>(all: readonly T[]) =>
          all
            .filter(
              ({ id, updatedAtMs }) =>
                updatedAtMs >= window.windowStartMs &&
                updatedAtMs <= window.windowEndMs &&
                (updatedAtMs > Number(time) || (updatedAtMs === Number(time) && id > last)),
            )
            .sort((a, b) => a.updatedAtMs - b.updatedAtMs || (a.id < b.id ? -1 : 1))
            .slice(0, PAGE);
        const read = window.phase === "issues" ? page(tickets) : page(notes);
        const changes = await Promise.all(
          read.map(async (one) =>
            "key" in one
              ? {
                  kind: "issue" as const,
                  sourceEventId: `poll:issue:${one.id}:${one.updatedAtMs}` as const,
                  observedAtMs: one.updatedAtMs,
                  issue: await issue(one),
                }
              : {
                  kind: "comment" as const,
                  sourceEventId: `poll:comment:${one.id}:${one.updatedAtMs}` as const,
                  observedAtMs: one.updatedAtMs,
                  issueId: one.ticketId,
                  teamId: teams.get(one.ticketId) ?? "",
                  comment: comment(one),
                },
          ),
        );
        const full = read.length === PAGE ? read.at(-1) : undefined;
        const windowCompleted = !full && window.phase === "comments";
        const inProgress = full
          ? { ...window, endCursor: `${full.updatedAtMs}:${full.id}` }
          : { ...window, phase: "comments" as const, endCursor: null };
        const nextCursor = windowCompleted
          ? { watermarkMs: window.windowEndMs }
          : { watermarkMs: cursor.watermarkMs, inProgress };
        return ok({ changes, nextCursor, windowCompleted });
      }),

    createIssue: ({ rendered, clientIssueId }) =>
      attempt(async () => {
        const fields = sent(rendered, "create_issue");
        if (!fields) return invalid("rendered", "not the rendered issue");
        if (!allowed.has(fields.teamId))
          return fail({ kind: "scope_violation", rule: "allowed_teams", reason: "the team is not allowed" });
        if (clientIssueId !== undefined) return unsupported("clientSuppliedIds");
        if (fields.milestoneId !== undefined) return unsupported("milestones");
        const { teamId, title, description, stateId, labelIds, priority, markerKey } = fields;
        if (markerKey && (await visible()).some((one) => one.teamId === teamId && marked(one.body, markerKey)))
          return fail({ kind: "conflict", resource: "issue", message: "an issue with this marker exists" });
        return receipt(
          await api.create({
            teamId,
            title,
            body: description,
            ...(stateId !== undefined && { stateId }),
            ...(labelIds && { labelIds }),
            ...(priority !== undefined && { priority }),
          }),
        );
      }, "createIssue"),

    updateIssue: ({ rendered }) =>
      attempt(async () => {
        const fields = sent(rendered, "update_issue");
        if (!fields) return invalid("rendered", "not the rendered update");
        if (fields.milestoneId !== undefined) return unsupported("milestones");
        if (!(await find(fields.issueId))) return missing("issue", fields.issueId);
        const { title, description, labelIds, priority } = fields;
        return receipt(
          await api.update(fields.issueId, {
            ...(title !== undefined && { title }),
            ...(description !== undefined && { body: description }),
            ...(labelIds && { labelIds }),
            ...(priority !== undefined && { priority }),
          }),
        );
      }, "updateIssue"),

    updateIssueStatus: ({ issueId, stateId }) =>
      attempt(async () => {
        const ticket = await find(issueId);
        if (!ticket) return missing("issue", issueId);
        if (!(await api.states(ticket.teamId)).some((state) => state.id === stateId))
          return invalid("stateId", "not a state of the issue's team");
        return receipt(await api.update(issueId, { stateId }));
      }, "updateIssueStatus"),

    createComment: ({ rendered }) =>
      attempt(async () => {
        const fields = sent(rendered, "comment");
        if (!fields) return invalid("rendered", "not the rendered comment");
        const { issueId, body, markerKey } = fields;
        if (!(await find(issueId))) return missing("issue", issueId);
        const before =
          markerKey && (await api.notes()).find((note) => note.ticketId === issueId && marked(note.body, markerKey));
        if (before)
          return before.body === body
            ? noteReceipt(before)
            : fail({ kind: "conflict", resource: "issue", message: "a comment with this marker exists" });
        return noteReceipt(await api.addNote(issueId, body));
      }, "createComment"),

    createBlockingRelation: async () => unsupported("blockingRelations"),

    probe: (query) =>
      attempt<WorkSourceProbeResult>(async () => {
        const observedAtMs = Date.now();
        const absent = ok({ variant: "absent" as const, authoritative: false, observedAtMs });
        const present = (targetId: string, fields: readonly string[]) =>
          ok(
            fields.length
              ? {
                  variant: "present_conflicting" as const,
                  targetId,
                  observedAtMs,
                  conflict: { kind: "fields" as const, fields, reason: "the tracker has other values" },
                }
              : { variant: "present_matching" as const, targetId, observedAtMs },
          );
        const differing = (ticket: Ticket, expected: Readonly<Record<string, unknown>>) => {
          const { title, description, stateId, priority, labelIds } = expected;
          const wanted = { title, description, stateId, priority, labelIds };
          const found: Record<string, unknown> = { ...ticket, description: ticket.body };
          found.labelIds = [...ticket.labelIds].sort();
          return Object.entries(wanted).flatMap(([name, value]) =>
            value === undefined || JSON.stringify(value) === JSON.stringify(found[name]) ? [] : [name],
          );
        };
        if (query.kind === "blocking_relation") return unsupported("blockingRelations");
        const expected = query.expectedRendered?.renderedFields;
        const wrong = () => invalid("expectedRendered", "it is not for this target");

        if (query.kind === "issue") {
          const { mappedExternalId, markerKey, teamId } = query;
          const ticket = (await visible()).find(
            (one) =>
              one.id === mappedExternalId ||
              (markerKey !== undefined && (!teamId || one.teamId === teamId) && marked(one.body, markerKey)),
          );
          if (!ticket) return absent;
          if (expected && expected.kind !== "create_issue") return wrong();
          if (!expected) return present(ticket.id, []);
          const team = ticket.teamId === expected.teamId ? [] : ["teamId"];
          return present(ticket.id, [...team, ...differing(ticket, expected)]);
        }

        const ticket = await find(query.issueId);
        if (!ticket) return missing("issue", query.issueId);
        if (expected && (!("issueId" in expected) || expected.issueId !== ticket.id)) return wrong();
        if (query.kind === "comment") {
          if (expected && expected.kind !== "comment") return wrong();
          const note = (await api.notes()).find(
            (one) => one.ticketId === ticket.id && marked(one.body, query.markerKey),
          );
          if (!note) return absent;
          return present(note.id, expected && expected.body !== note.body ? ["body"] : []);
        }
        if (expected && expected.kind !== "update_issue" && expected.kind !== "update_status") return wrong();
        return present(ticket.id, [
          ...differing(ticket, { stateId: query.expectedStateId }),
          ...differing(ticket, { ...expected }),
        ]);
      }),
  };
}
