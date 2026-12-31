// A work-source connector for a tool with open and done states. `TrackerApi` describes its HTTP service.
// Take only types from the factory: a folder of your own can't import its code.

import type {
  IssueFacts,
  ObjectAuthorshipEvidence,
  QueueDependencyState,
  QueueObservation,
  QueueReader,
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
  readonly projectId?: string;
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
  readonly visibility?: "private" | "workspace";
  readonly memberAccountIds?: readonly string[];
  readonly hasGuests?: boolean;
  readonly integrations?: readonly WorkSourceIntegrationSnapshot[];
  /** The tool cut its lists of members or integrations. */
  readonly truncated?: boolean;
}

export interface State {
  readonly id: string;
  readonly teamId: string;
  readonly name: string;
  readonly category: string;
}

export type Patch = Partial<Pick<Ticket, "title" | "body" | "projectId" | "stateId" | "labelIds" | "priority">>;

/** The tool. A failed call throws an error with the HTTP `status`, or none if the reply was lost. */
export interface TrackerApi {
  me(): Promise<{ readonly workspaceId: string; readonly actorId: string }>;
  team(teamId: string): Promise<Team>;
  states(teamId: string): Promise<readonly State[]>;
  tickets(): Promise<readonly Ticket[]>;
  issueFacts(ids: readonly string[]): Promise<
    readonly {
      readonly ticket: Pick<Ticket, "id" | "key" | "teamId" | "archived" | "revision">;
      readonly state: State | undefined;
      readonly links: readonly Link[];
    }[]
  >;
  notes(): Promise<readonly Note[]>;
  links(): Promise<readonly Link[]>;
  create(ticket: Patch & { readonly teamId: string; readonly title: string; readonly body: string }): Promise<Ticket>;
  update(id: string, patch: Patch): Promise<Ticket>;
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
      issueFacts: (ids) => request("/issue-facts", "POST", { ids }),
      notes: () => request("/notes"),
      links: () => request("/links"),
      create: (ticket) => request("/tickets", "POST", ticket),
      update: (id, patch) => request(`/tickets?id=${encodeURIComponent(id)}`, "PATCH", patch),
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
): WorkSource & QueueReader & Required<Pick<WorkSource, "updateIssue">> {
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
      unattributedReason: reason ?? "edited_unverified",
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

  const relationsOf = (id: string, links: readonly Link[]) =>
    links
      .filter((link) => link.from === id || link.to === id)
      .map(({ id, from, to, type }) => ({
        id,
        direction: from === id ? ("forward" as const) : ("inverse" as const),
        type,
        issueId: from,
        relatedIssueId: to,
      }));

  async function issue(ticket: Ticket): Promise<WorkSourceIssue> {
    const state = await stateOf(ticket);
    if (!state) throw new Error("unknown state");
    const notes = (await api.notes()).filter((note) => note.ticketId === ticket.id);
    const links = await api.links();
    return {
      id: ticket.id,
      identifier: ticket.key,
      teamId: ticket.teamId,
      ...(ticket.projectId !== undefined && { projectId: ticket.projectId }),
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
      relations: relationsOf(ticket.id, links),
    };
  }

  const receipt = ({ id, key, teamId, revision, updatedAtMs }: Ticket) =>
    ok({ issueId: id, identifier: key, teamId, sourceRevision: revision, updatedAtMs });
  return {
    instanceId,
    capabilities: () => ({
      port: "work-source",
      connector: "connector-example",
      webhooks: false,
      polling: false,
      clientSuppliedIds: false,
      perRevisionAuthor: false,
      blockingRelations: false,
      milestones: false,
    }),

    health: async () => {
      try {
        const { workspaceId, actorId } = await api.me();
        return { status: "ok", workspaceId, actorId, actorKind: "human" };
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
            teamVisibility: visibility ?? unknown,
            audience:
              truncated || memberAccountIds === undefined || hasGuests === undefined
                ? unknown
                : { memberAccountIds, hasGuests },
            integrations: truncated ? unknown : (integrations ?? unknown),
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

    getIssueFacts: (ids) =>
      attempt(async () => {
        const wanted = new Set(ids);
        const facts: IssueFacts[] = [];
        for (const { ticket, state, links } of await api.issueFacts(ids)) {
          const { id, key, teamId, archived, revision } = ticket;
          if (!wanted.delete(id)) return fail({ kind: "malformed_payload", reason: "unexpected batch issue" });
          if (!allowed.has(teamId)) return missing("issue", id);
          if (!state || state.teamId !== teamId || !CATEGORIES.includes(state.category))
            return fail({ kind: "malformed_payload", reason: "unknown state category" });
          facts.push({
            id,
            identifier: key,
            teamId,
            category: state.category as WorkflowStateCategory,
            archived,
            sourceRevision: revision,
            relations: relationsOf(id, links),
          });
        }
        for (const id of wanted) return missing("issue", id);
        return ok(facts);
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

    listQueue: (observeIds = []) =>
      attempt(async () => {
        const wanted = new Set(observeIds);
        const observed = new Map<string, QueueObservation["state"]>();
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
          return { key: blocker?.key ?? id, sourceId: id, state };
        };
        const tickets = [];
        let backlog = 0;
        for (const ticket of all.filter((one) => allowed.has(one.teamId) && !one.archived)) {
          const category = (await stateOf(ticket))?.category;
          if (category === undefined || !CATEGORIES.includes(category))
            return fail({ kind: "malformed_payload", reason: "unknown queue state category" });
          if (wanted.has(ticket.id)) {
            const state =
              category === "completed"
                ? "done"
                : category === "canceled"
                  ? "cancelled"
                  : category === "duplicate"
                    ? "unknown"
                    : "open";
            observed.set(ticket.id, state);
          }
          if (category === "triage" || category === "backlog") backlog += 1;
          if (category !== "unstarted" && category !== "started") continue;
          const blockers = links.filter((link) => link.type === "blocks" && link.to === ticket.id);
          tickets.push({
            key: ticket.key,
            sourceId: ticket.id,
            sourceRevision: ticket.revision,
            title: ticket.title,
            url: `${TRACKER_URL}/${encodeURIComponent(ticket.key)}`,
            category: category as "unstarted" | "started",
            priority: ticket.priority,
            createdAtMs: ticket.createdAtMs,
            dependsOn: await Promise.all(blockers.map((link) => dependency(link.from))),
          });
        }
        return ok({
          tickets,
          complete: true,
          backlog: { count: backlog, complete: true },
          ...(wanted.size > 0 && {
            observations: [...wanted].map((sourceId) => ({ sourceId, state: observed.get(sourceId) ?? "unknown" })),
          }),
        });
      }),

    listWorkflowStates: (teamId) =>
      attempt(async () => {
        if (!allowed.has(teamId)) return missing("team", teamId);
        const states = await api.states(teamId);
        if (states.some((state) => !CATEGORIES.includes(state.category)))
          return fail({ kind: "malformed_payload", reason: "unknown state category" });
        return ok(states.map((state) => ({ ...state, category: state.category as WorkflowStateCategory })));
      }),

    createIssue: ({ rendered, clientIssueId }) =>
      attempt(async () => {
        const fields = sent(rendered, "create_issue");
        if (!fields) return invalid("rendered", "not the rendered issue");
        if (!allowed.has(fields.teamId))
          return fail({ kind: "scope_violation", rule: "allowed_teams", reason: "the team is not allowed" });
        if (clientIssueId !== undefined) return unsupported("clientSuppliedIds");
        if (fields.milestoneId !== undefined) return unsupported("milestones");
        const { teamId, title, description, projectId, stateId, labelIds, priority, markerKey } = fields;
        if (markerKey && (await visible()).some((one) => one.teamId === teamId && marked(one.body, markerKey)))
          return fail({ kind: "conflict", resource: "issue", message: "an issue with this marker exists" });
        return receipt(
          await api.create({
            teamId,
            title,
            body: description,
            ...(projectId !== undefined && { projectId }),
            ...(stateId !== undefined && { stateId }),
            ...(labelIds && { labelIds }),
            ...(priority !== undefined && { priority }),
          }),
        );
      }, "createIssue"),

    // Optional generic edits are separate from the operations used by admission.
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

    syncIssueStatus: (issueId, claim, writeFailed) =>
      attempt(async () => {
        const read = async () => {
          const [fact] = await api.issueFacts([issueId]);
          if (fact?.ticket.id !== issueId || !allowed.has(fact.ticket.teamId)) return;
          const { teamId, archived } = fact.ticket;
          if (!fact.state || fact.state.teamId !== teamId) throw new Error("unknown state");
          return { issueId, teamId, archived, stateId: fact.state.id };
        };
        const before = await read();
        if (!before) return missing("issue", issueId);
        const stateId = await claim(before);
        if (stateId === undefined) return ok(undefined);
        if (before.archived || before.stateId === stateId) return ok(before);
        if (!(await api.states(before.teamId)).some((state) => state.id === stateId))
          return invalid("stateId", "not a state of the issue's team");
        try {
          await api.update(issueId, { stateId });
        } catch (cause) {
          writeFailed?.(failure(cause, "syncIssueStatus"));
        }
        const after = await read();
        return after ? ok(after) : missing("issue", issueId);
      }),

    createBlockingRelation: async () => unsupported("blockingRelations"),
  };
}
