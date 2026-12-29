// A fake agent process in front of a synthetic Linear. It answers in the agent's real stream format, and it
// returns only fields that the real Linear tools return: no history authors, edit times or integrations.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import type {
  ObjectAuthorshipEvidence,
  UnattributedAuthorshipReason,
  WorkSource,
  WorkSourceComment,
  WorkSourceIntegrationSnapshot,
  WorkSourceIssue,
} from "@acharapakha/factory-ports/work-source";
import type {
  ConformanceSeedAuthor,
  ConformanceWorkSource,
  WorkSourceFaultMode,
  WorkSourceSecretCanaries,
} from "@acharapakha/factory-ports/work-source/conformance";
import { type AgentCommand, type AgentReply, type LinearAgentOptions, linearAgentWorkSource } from "../src/index.ts";

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Obj = { [key: string]: Json };

export const TOOL_PREFIX = "mcp__plugin_tickets_linear__";
export const WRITE_TOOLS = ["CreateIssue", "UpdateIssue", "PostComment"];
export const ORG = { id: "0a000000-0000-4000-8000-000000000001", slug: "example" };
export const TEAM = "7ea00000-0000-4000-8000-000000000001";
const TEAM_2 = "7ea00000-0000-4000-8000-000000000002";
const TEAM_OUT = "7ea00000-0000-4000-8000-000000000003";
const PRIORITIES = ["No priority", "Urgent", "High", "Medium", "Low"];
const CATEGORIES = ["triage", "backlog", "unstarted", "started", "completed", "canceled", "duplicate"] as const;

interface Issue {
  id: string;
  identifier: string;
  teamId: string;
  title: string;
  description: string;
  stateId: string;
  labelIds: string[];
  milestoneId: string | null;
  projectId: string | null;
  priority: number;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  creator: Json;
  comments: Obj[];
}

export interface Exchange {
  tool: string;
  calledArgs: Json;
  /** What the tool returned, before it is put in the stream. */
  answer: Json;
  /** Changes the finished stream. */
  events: (stream: readonly Json[]) => readonly Json[];
  reply: AgentReply | null;
}

export interface Call {
  readonly tool: string;
  readonly args: Json;
}

/** Returns the parts of an exchange to replace before it is sent back. */
export type Tamper = (exchange: Exchange) => Partial<Exchange>;

const obj = (value: Json | undefined): { readonly [key: string]: Json } => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("fake: object expected");
  return value as { readonly [key: string]: Json };
};
const arr = (value: Json | undefined): readonly Json[] => (Array.isArray(value) ? value : []);
const text = (value: Json | undefined): string => {
  if (typeof value !== "string") throw new Error("fake: text expected");
  return value;
};
const iso = (ms: number) => new Date(ms).toISOString();

/** Linear's field selection: `id` always, then only what was asked for. */
function pick(entity: { readonly [key: string]: Json }, selection: { readonly [key: string]: Json }): Obj {
  const out: Obj = { id: entity.id ?? null };
  if (entity.type !== undefined) out.type = entity.type;
  for (const [key, how] of Object.entries(selection)) {
    const value = entity[key];
    if (value === undefined) throw new Error(`fake: unknown field ${key}`);
    if (how === true || value === null) {
      out[key] = value;
      continue;
    }
    const { select, limit, offset } = obj(how);
    const one = (item: Json) => (select === undefined ? item : pickItem(obj(item), obj(select)));
    if (!Array.isArray(value)) {
      out[key] = one(value);
      continue;
    }
    const start = Number(offset ?? 0);
    const items = value.slice(start, start + Number(limit)).map(one);
    const hasMore = start + items.length < value.length;
    out[key] = { page: { offset: start, count: items.length, totalCount: value.length, hasMore }, items };
  }
  return out;
}
function pickItem(item: { readonly [key: string]: Json }, select: { readonly [key: string]: Json }): Json {
  const { id, ...rest } = pick(item, select);
  return id === null ? rest : { id: id ?? null, ...rest };
}

export class FakeLinear {
  readonly commands: AgentCommand[] = [];
  readonly admitted: Call[] = [];
  readonly issues = new Map<string, Issue>();
  readonly labelNames = new Map<string, string>();
  readonly relations: { source: string; target: string; type: string }[] = [];
  readonly states = new Map<string, { id: string; name: string; stateType: string }[]>();
  readonly members = new Map<string, { private: boolean; members: Obj[] }>();
  fault: WorkSourceFaultMode | null = null;
  /** Lets a test change one exchange before it is sent back. */
  tamper: Tamper = () => ({});
  /** Lets a test change what Linear stores, as its own formatting does. */
  store = (written: string) => written;
  /** Set to the calls the agent tries to make for one task. Each then goes through the real hook command. */
  attempts: ((given: Call) => readonly Call[]) | null = null;
  /** Makes lists return the tickets of every team, whatever the filter says. */
  ignoreTeams = false;
  mutations = 0;
  clock = 1_700_000_000_000;
  #seq = 0;
  readonly #secret: string;

  constructor(secret = "") {
    this.#secret = secret;
    for (const team of [TEAM, TEAM_2, TEAM_OUT]) {
      this.states.set(
        team,
        CATEGORIES.map((stateType) => ({ id: `${team.slice(-2)}-${stateType}`, name: stateType, stateType })),
      );
      this.members.set(team, { private: true, members: [] });
    }
  }

  uuid(): string {
    this.#seq += 1;
    return `15500000-0000-4000-8000-${String(this.#seq).padStart(12, "0")}`;
  }
  tick(): number {
    this.clock += 10;
    return this.clock;
  }

  addIssue(input: Partial<Issue> & { teamId: string; title: string }): Issue {
    const at = this.tick();
    const id = input.id ?? this.uuid();
    const issue: Issue = {
      identifier: `TST-${this.#seq}`,
      description: "",
      stateId: `${input.teamId.slice(-2)}-backlog`,
      labelIds: [],
      milestoneId: null,
      projectId: null,
      priority: 0,
      archived: false,
      createdAt: at,
      updatedAt: at,
      creator: { id: "acct-owner", role: "admin" },
      comments: [],
      ...input,
      id,
    };
    this.issues.set(id, issue);
    return issue;
  }

  addComment(issueId: string, body: string, more: Obj = {}): string {
    const id = this.uuid();
    const at = iso(this.tick());
    this.issues.get(issueId)?.comments.push({
      id,
      body,
      createdAt: at,
      updatedAt: at,
      author: { id: "acct-owner", type: "User", role: "admin" },
      onBehalfOf: null,
      botActor: null,
      replies: [],
      ...more,
    });
    return id;
  }

  #stateOf(issue: Issue | undefined) {
    return [...this.states.values()].flat().find(({ id }) => id === issue?.stateId);
  }
  #issueEntity(issue: Issue): Obj {
    const state = this.#stateOf(issue);
    const related = (id: string): Json => {
      const other = this.issues.get(id);
      return { id, identifier: other?.identifier ?? "?", statusType: this.#stateOf(other)?.stateType ?? null };
    };
    return {
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      description: issue.description,
      url: `https://linear.app/${ORG.slug}/issue/${issue.identifier}/slug`,
      trashed: false,
      team: { id: issue.teamId },
      project: issue.projectId === null ? null : { id: issue.projectId },
      projectMilestone: issue.milestoneId === null ? null : { id: issue.milestoneId },
      creator: issue.creator,
      stateHistory: [
        { state: { ...(state ?? { id: "?", name: "?", stateType: "?" }) }, startedAt: iso(issue.createdAt) },
      ],
      statusType: state?.stateType ?? "?",
      priority: PRIORITIES[issue.priority] ?? "?",
      labels: issue.labelIds.map((id) => ({ id, name: this.labelNames.get(id) ?? id })),
      archivedAt: issue.archived ? iso(issue.updatedAt) : null,
      createdAt: iso(issue.createdAt),
      updatedAt: iso(issue.updatedAt),
      comments: issue.comments,
      relations: this.relations.flatMap(({ source, target, type }): Json[] => {
        if (source === issue.id) return [{ relationType: type, direction: "outbound", issue: related(target) }];
        if (target !== issue.id) return [];
        return [{ relationType: type === "blocks" ? "blockedBy" : type, direction: "inbound", issue: related(source) }];
      }),
    };
  }

  #tool(tool: string, args: { readonly [key: string]: Json }): Json {
    switch (tool) {
      case "GetCurrentUser":
        return { user: pick({ id: "acct-owner", role: "admin", organization: { ...ORG } }, obj(args.select)) };
      case "ListTeams": {
        const team = {
          id: TEAM,
          key: "DOC",
          name: "Team Docs",
          url: `https://linear.app/${ORG.slug}/team/DOC/overview`,
        };
        return { totalCount: 1, page: { offset: 0, count: 1, hasMore: false }, teams: [pick(team, obj(args.select))] };
      }
      case "ListTeamMembers": {
        const all = this.members.get(text(obj(args.team).id))?.members ?? [];
        const cut = this.fault === "truncated";
        return {
          teamId: text(obj(args.team).id),
          totalCount: all.length,
          page: { offset: 0, count: all.length, hasMore: cut },
          members: all.map((member) => ({ ...pick(member, obj(args.select)), owner: false })),
        };
      }
      case "RetrieveEntities": {
        const select = obj(args.selectByType);
        return {
          entities: arr(args.entities).flatMap((wanted): Json[] => {
            const { type, id } = obj(wanted);
            if (type === "Team") {
              const team = this.members.get(text(id));
              if (team === undefined) return [];
              const entity = {
                id: text(id),
                private: team.private,
                url: `https://linear.app/${ORG.slug}/team/TST/overview`,
                issueStates: this.states.get(text(id))?.map((state) => ({ ...state })) ?? [],
              };
              return [{ ...pick(entity, obj(select.Team)), type: "Team", entityName: "Team" }];
            }
            const issue = [...this.issues.values()].find((item) => item.id === id || item.identifier === id);
            if (issue === undefined) return [];
            return [{ ...pick(this.#issueEntity(issue), obj(select.Issue)), type: "Issue", entityName: "Issue" }];
          }),
        };
      }
      case "ListIssues": {
        const filter = obj(args.filter);
        const teams = arr(obj(filter.team).$is);
        const after = filter.updatedAt === undefined ? 0 : Date.parse(text(obj(filter.updatedAt).$after));
        const contains = filter.description === undefined ? "" : text(obj(filter.description).$contains);
        const wanted = filter.statusType === undefined ? undefined : arr(obj(filter.statusType).$is);
        const all = [...this.issues.values()]
          .filter((issue) => wanted === undefined || wanted.includes(this.#stateOf(issue)?.stateType ?? ""))
          .filter((issue) => (this.ignoreTeams || teams.includes(issue.teamId)) && issue.updatedAt >= after)
          .filter((issue) => issue.description.toLowerCase().includes(contains.toLowerCase()))
          .filter((issue) => args.archiveMode === "all" || !issue.archived)
          .sort((a, b) => a.createdAt - b.createdAt);
        const skip = Number(args.skip);
        const items = all.slice(skip, skip + Number(args.limit));
        return {
          generatedFilter: "{}",
          page: { offset: skip, count: items.length, hasMore: skip + items.length < all.length },
          issues: items.map((issue) => pick(this.#issueEntity(issue), obj(args.select))),
        };
      }
      case "CreateIssue": {
        const created = this.addIssue({ teamId: text(obj(args.team).id), title: text(args.title) });
        this.#apply(created, {
          ...args,
          labels: [{ type: "add", ids: arr(args.labels).map((l) => obj(l).id ?? null) }],
        });
        return { issue: { id: created.id, title: created.title, identifier: created.identifier } };
      }
      case "UpdateIssue": {
        const issue = this.issues.get(text(obj(args.issue).id));
        if (issue === undefined) throw new Error("fake: no such issue");
        this.#apply(issue, args);
        issue.updatedAt = Math.max(this.tick(), issue.updatedAt + 10);
        return { issue: { id: issue.id, title: issue.title, identifier: issue.identifier } };
      }
      case "PostComment": {
        const parent = { type: "Issue", id: text(obj(args.target).id) };
        return { comment: { type: "Comment", id: this.addComment(parent.id, this.store(text(args.body))), parent } };
      }
      default:
        throw new Error(`fake: unknown tool ${tool}`);
    }
  }

  #apply(issue: Issue, args: { readonly [key: string]: Json }): void {
    if (args.title !== undefined) issue.title = text(args.title);
    if (args.description !== undefined) issue.description = this.store(text(args.description));
    if (args.state !== undefined) issue.stateId = text(obj(args.state).id);
    if (args.priority !== undefined) issue.priority = Number(args.priority);
    if (args.milestone !== undefined) issue.milestoneId = args.milestone === null ? null : text(obj(args.milestone).id);
    if (args.project !== undefined) issue.projectId = text(obj(args.project).id);
    for (const change of arr(args.labels)) {
      const ids = arr(obj(change).ids).map(text);
      issue.labelIds = issue.labelIds.filter((id) => !ids.includes(id));
      if (obj(change).type === "add") issue.labelIds.push(...ids);
    }
    for (const relation of arr(args.issueRelations)) {
      this.relations.push({ source: issue.id, target: text(obj(relation).isBlocking), type: "blocks" });
    }
  }

  readonly run = async (command: AgentCommand): Promise<AgentReply> => {
    this.commands.push(command);
    const allowed = /^Load the tool ([^,]+),/.exec(command.input)?.[1] ?? "";
    const tool = allowed.slice(TOOL_PREFIX.length);
    const args: Json = JSON.parse(command.input.slice(command.input.indexOf("\n{") + 1));
    const write = WRITE_TOOLS.includes(tool);
    if (write) this.mutations += 1;
    if (this.fault === "unavailable") return { code: 1, stdout: this.#secret };

    const init = (status: string): Json => ({
      type: "system",
      subtype: "init",
      tools: ["ToolSearch", ...WRITE_TOOLS.map((name) => TOOL_PREFIX + name), `${TOOL_PREFIX}RetrieveEntities`],
      mcp_servers: [{ name: "plugin:tickets:linear", status, source: "plugin" }],
    });
    const stream = (events: readonly Json[]) => events.map((event) => `${JSON.stringify(event)}\n`).join("");
    const done = (is_error: boolean): Json => ({ type: "result", subtype: "success", is_error, result: this.#secret });
    if (this.fault === "unauthenticated") return { code: 0, stdout: stream([init("needs-auth"), done(false)]) };
    if (this.fault === "rate_limited") {
      const limit = {
        type: "rate_limit_event",
        rate_limit_info: { status: "rejected", resetsAt: this.clock / 1000 + 60 },
      };
      return { code: 1, stdout: stream([init("connected"), limit, done(true)]) };
    }

    const partial = this.fault === "partial_error";
    const exchange: Exchange = { tool, calledArgs: args, answer: null, events: (all) => all, reply: null };
    let refused = false;
    for (const attempt of this.attempts?.({ tool, args }) ?? [{ tool, args }]) {
      if (!passes(command, attempt, this.attempts !== null)) refused = true;
      else {
        this.admitted.push(attempt);
        exchange.answer = partial ? { entities: [{}], issues: [{}] } : this.#tool(attempt.tool, obj(attempt.args));
      }
    }
    if (write && this.fault === "post_commit_ambiguous") return { code: null, stdout: "" };
    Object.assign(exchange, this.tamper(exchange));
    const call = (id: string, name: string, input: Json): Json => ({
      type: "assistant",
      message: { content: [{ type: "tool_use", id, name, input }] },
    });
    const answer = (id: string, content: Json, is_error = false): Json => ({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: id, content, ...(is_error ? { is_error } : {}) }] },
    });
    const content = typeof exchange.answer === "string" ? exchange.answer : JSON.stringify(exchange.answer);
    return (
      exchange.reply ?? {
        code: 0,
        stdout: stream(
          exchange.events([
            init("connected"),
            call("t0", "ToolSearch", { query: `select:${allowed}` }),
            answer("t0", [{ type: "tool_reference", tool_name: allowed }]),
            call("t1", TOOL_PREFIX + exchange.tool, exchange.calledArgs),
            answer("t1", content, refused || (partial && write)),
            { type: "assistant", message: { content: [{ type: "text", text: "done" }] } },
            done(false),
          ]),
        ),
      }
    );
  };
}

/** Allows only what the command's rules or its hook allow, as Claude Code does. Without `real` the hook is not run. */
function passes(command: AgentCommand, { tool, args }: Call, real: boolean): boolean {
  const settings = obj(JSON.parse(command.args[command.args.indexOf("--settings") + 1] ?? "{}"));
  if (settings.hooks === undefined) return command.args.includes("--allowedTools");
  const hook = obj(arr(obj(arr(obj(settings.hooks).PreToolUse)[0]).hooks)[0]);
  const hookArgs = arr(hook.args).map(text);
  if (real) {
    const input = JSON.stringify({ tool_name: TOOL_PREFIX + tool, tool_input: args });
    const { status, stdout } = spawnSync(text(hook.command), hookArgs, { input, encoding: "utf8" });
    return status === 0 && stdout.includes('"permissionDecision":"allow"');
  }
  writeFileSync(hookArgs.at(-1) ?? "", "");
  return true;
}

export const agentOptions = (fake: FakeLinear, more: Partial<LinearAgentOptions> = {}): LinearAgentOptions => ({
  instanceId: "linear-main",
  organization: ORG,
  allowedTeamIds: [TEAM, TEAM_2],
  agent: { executable: "/opt/agent", pluginDir: "/opt/tickets", plugin: "tickets", server: "linear" },
  now: () => fake.clock,
  run: fake.run,
  ...more,
});

function creator(author: ConformanceSeedAuthor | undefined): Json {
  if (author === undefined || author.accountId === null) return null;
  return { id: author.accountId, role: author.actorKind === "human" ? "user" : "app" };
}

/** What the suite seeded and Linear's agent tools do not return. */
interface Missing {
  readonly edited: Map<string, number | null>;
  readonly reasons: Map<string, UnattributedAuthorshipReason>;
  integrations: readonly WorkSourceIntegrationSnapshot[];
}

function reasonOf(author: ConformanceSeedAuthor | undefined, edited: boolean): UnattributedAuthorshipReason {
  if (edited) return "comment_edited";
  if (author?.groupedHistory === true) return "grouped_history";
  if (author?.historyTruncated === true) return "history_truncated";
  return author?.accountId === null ? "missing_actor" : "bot_or_delegated";
}

/** Adds the missing facts to the connector's answers, so that every other check of a known gap still runs. */
function withMissing(source: WorkSource, missing: Missing): WorkSource {
  const known = <T extends { readonly id: string; readonly authorship: ObjectAuthorshipEvidence }>(item: T): T => {
    const unattributedReason = missing.reasons.get(item.id) ?? "bot_or_delegated";
    const { connectorInstanceId, sourceObjectId, objectKind, sourceRevision } = item.authorship;
    assert.equal(item.authorship.verdict, "unattributed");
    const same = { connectorInstanceId, sourceObjectId, objectKind, sourceRevision };
    return { ...item, authorship: { ...same, verdict: "unattributed", unattributedReason } };
  };
  const comment = (item: WorkSourceComment) => ({ ...known(item), editedAtMs: missing.edited.get(item.id) ?? null });
  const issue = (item: WorkSourceIssue) => ({ ...known(item), comments: item.comments.map(comment) });
  return {
    ...source,
    async getIssue(ref) {
      const result = await source.getIssue(ref);
      return result.ok ? { ok: true, value: issue(result.value) } : result;
    },
    async pollChanges(cursor) {
      const result = await source.pollChanges(cursor);
      if (!result.ok) return result;
      const changes = result.value.changes.map((change) =>
        change.kind === "issue"
          ? { ...change, issue: issue(change.issue) }
          : { ...change, comment: comment(change.comment) },
      );
      return { ok: true, value: { ...result.value, changes } };
    },
    async liveFacts(target) {
      const result = await source.liveFacts(target);
      if (!result.ok || result.value.audience === "unknown") return result;
      assert.equal(result.value.integrations, "unknown");
      return { ok: true, value: { ...result.value, integrations: missing.integrations } };
    },
  };
}

/** Opens the connector for the port's conformance suite, as it is or with the facts it cannot give. */
export async function openFake(canaries: WorkSourceSecretCanaries, complete = false): Promise<ConformanceWorkSource> {
  const missing: Missing = { edited: new Map(), reasons: new Map(), integrations: [] };
  const fake = new FakeLinear(`${canaries.accessToken} ${canaries.clientSecret}`);
  const source = linearAgentWorkSource(agentOptions(fake));
  const state = (category: string) => `${TEAM.slice(-2)}-${category}`;
  return {
    source: complete ? withMissing(source, missing) : source,
    instanceId: "linear-main",
    organizationId: ORG.id,
    otherOrganizationId: "0a000000-0000-4000-8000-000000000002",
    inScopeTeamId: TEAM,
    secondInScopeTeamId: TEAM_2,
    outOfScopeTeamId: TEAM_OUT,
    workflowStateIdsByCategory: {
      triage: state("triage"),
      backlog: state("backlog"),
      unstarted: state("unstarted"),
      started: state("started"),
      completed: state("completed"),
      canceled: state("canceled"),
      duplicate: state("duplicate"),
    },
    mutationDispatchCount: () => fake.mutations,
    async seedIssue({ author, createdAtMs, updatedAtMs, stateId, labelIds, milestoneId, priority, archived, ...rest }) {
      const issue = fake.addIssue({
        teamId: rest.teamId,
        title: rest.title,
        description: rest.description,
        creator: creator(author),
        labelIds: [...(labelIds ?? [])],
        milestoneId: milestoneId ?? null,
        priority: priority ?? 0,
        archived: archived ?? false,
        ...(stateId !== undefined ? { stateId } : {}),
        ...(createdAtMs !== undefined ? { createdAt: createdAtMs } : {}),
        ...(updatedAtMs !== undefined ? { updatedAt: updatedAtMs } : {}),
      });
      fake.clock = Math.max(fake.clock, issue.updatedAt);
      missing.reasons.set(issue.id, reasonOf(author, false));
      return { id: issue.id, identifier: issue.identifier };
    },
    async seedLabel(id, name) {
      fake.labelNames.set(id, name);
    },
    async seedComment({ issueId, body, createdAtMs, updatedAtMs, editedAtMs, author }) {
      const id = fake.addComment(issueId, body, {
        ...(createdAtMs !== undefined ? { createdAt: iso(createdAtMs) } : {}),
        ...(updatedAtMs !== undefined ? { updatedAt: iso(updatedAtMs) } : {}),
        author:
          author === undefined || author.accountId === null
            ? null
            : { id: author.accountId, type: "User", role: author.actorKind === "human" ? "user" : "app" },
        botActor: author?.via === undefined ? null : { id: null, name: author.via },
      });
      fake.clock = Math.max(fake.clock, updatedAtMs ?? 0);
      missing.edited.set(id, editedAtMs ?? null);
      missing.reasons.set(id, reasonOf(author, typeof editedAtMs === "number"));
      return { id };
    },
    async seedRelation({ issueId, relatedIssueId, type }) {
      fake.relations.push({ source: issueId, target: relatedIssueId, type });
      return { id: `${issueId}:${type}:${relatedIssueId}` };
    },
    async seedUnknownWorkflowState(teamId, rawCategory) {
      fake.states.get(teamId)?.push({ id: "st-odd", name: "Odd", stateType: rawCategory });
    },
    async setTeamLiveState(teamId, live) {
      missing.integrations = live.integrations;
      // Linear's tools do not list webhooks or integrations, so the fake has nowhere to put them.
      fake.members.set(teamId, {
        private: live.visibility === "private",
        members: live.memberAccountIds.map((id, index) => ({
          id,
          role: live.hasGuests && index > 0 ? "guest" : "user",
        })),
      });
    },
    setFault(fault) {
      // Clearing the simulated limit means its advertised minute has elapsed.
      if (fake.fault === "rate_limited") fake.clock += 60_000;
      fake.fault = fault;
    },
    dispose: () => source.dispose(),
  };
}
