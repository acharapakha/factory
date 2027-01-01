// Linear work-source connector that works through a short-lived headless agent with the owner's integration.

import { validateId } from "@acharapakha/factory-contracts";
import type {
  QueueReader,
  WorkSource,
  WorkSourceCapabilities,
  WorkSourceEffectClass,
  WorkSourceEffectDeclaration,
} from "@acharapakha/factory-ports/work-source";
import { type AgentSettings, type Arguments, linearAgent, type linearAgentCalls } from "./agent.ts";
import {
  category,
  decodeMembers,
  decodeTeamSearch,
  decodeTeamStates,
  decodeTeams,
  decodeUser,
  ID,
  MEMBER_FIELDS,
  TEAM_FIELDS,
  TEAM_SEARCH_FIELDS,
  TEAM_STATE_FIELDS,
  USER_FIELDS,
} from "./answers.ts";
import { attempt, Fault, invalid, malformed, notFound } from "./fault.ts";
import { pollChanges, skipOf } from "./poll.ts";
import { probe } from "./probe.ts";
import { type AgentProcess, runAgentProcess } from "./process.ts";
import { queueReader } from "./queue.ts";
import { approved, render } from "./render.ts";
import { id, type Scope, ticketReader } from "./tickets.ts";
import { ticketWriter } from "./write.ts";

export {
  type AgentQuota,
  type AgentSettings,
  linearAgentCalls,
  linearAgentRequirements,
  linearPlugin,
} from "./agent.ts";
export {
  type CreatedTicket,
  type CreateTicketsInput,
  type CreateTicketsResult,
  createTickets,
  type PlannedText,
  type RecoveryWait,
} from "./create.ts";
export { gateCommand } from "./gate.ts";
export { type ChangedTicket, type OrderTicketsInput, type OrderTicketsResult, orderTickets } from "./order.ts";
export { type PublishPlanInput, type PublishPlanResult, publishPlan } from "./plan.ts";
export type { AgentCommand, AgentProcess, AgentReply } from "./process.ts";
export {
  describeTicket,
  previewTicketList,
  readTicketList,
  type Ticket,
  type TicketCheck,
  type TicketList,
} from "./ticket-list.ts";

export interface LinearAgentOptions extends Scope {
  /** The Claude Code executable, and the plugin folder that carries the owner's Linear integration. */
  readonly agent: AgentSettings;
  /** Deadline of one agent process. */
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** One queue per project, including when a new setup replaces the reader. */
  readonly calls?: ReturnType<typeof linearAgentCalls>;
  /** Test seam; the default starts the real process. */
  readonly run?: AgentProcess;
}

const CAPABILITIES: WorkSourceCapabilities = {
  port: "work-source",
  connector: "connector-linear-agent",
  webhooks: false,
  polling: true,
  clientSuppliedIds: false,
  perRevisionAuthor: false,
  blockingRelations: true,
  milestones: true,
};

const declare = (
  effectClass: WorkSourceEffectClass,
  probe: string,
  caller_controlled: readonly string[],
): WorkSourceEffectDeclaration => ({
  effectClass,
  reach_floor: "project_inert",
  shipping: false,
  caller_controlled,
  live_facts: ["audience", "integrations", "triggers_executor"],
  triggers_executor: { probe: "team_integrations", on_unknown: "project_active" },
  probe,
  absenceAuthoritativeAfter: "never",
  tier: effectClass === "work_source_update_status" ? "T0" : "T1",
});
const ISSUE_TEXTS = ["title", "description", "labels", "milestone", "priority"];
const DECLARATIONS: readonly WorkSourceEffectDeclaration[] = [
  declare("work_source_create_issue", "find_issue_by_marker", ISSUE_TEXTS),
  declare("work_source_update_issue", "read_issue_state", ISSUE_TEXTS),
  declare("work_source_update_status", "read_issue_state", []),
  declare("work_source_comment", "find_comment_by_marker", ["body"]),
  declare("work_source_create_relation", "find_blocking_relation", []),
];

const teamName = (name: string) =>
  name.trim() === name && /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]{1,100}$/u.test(name);
const TEAM_PAGE_SIZE = 50;
const MAX_TEAM_PAGES = 5;

type DiscoveryOptions = Pick<LinearAgentOptions, "agent" | "run" | "calls"> & { signal?: AbortSignal };
const DISCOVERY_FAILED = { ok: false, code: "linear_login" } as const;

/** The login's workspace and the teams that Linear returns, with or without a search word. Nothing if unclear. */
async function discoverTeams(
  query: string | undefined,
  { agent: settings, run = runAgentProcess, calls, signal }: DiscoveryOptions,
) {
  if (signal?.aborted || !ID.test(settings.plugin) || !ID.test(settings.server)) return;
  const agent = linearAgent({ ...settings }, 60_000, Date.now, run, calls);
  signal?.addEventListener("abort", agent.stopReads, { once: true });
  const mode = calls ? "status" : undefined;
  try {
    const { organization } = decodeUser(await agent.read("GetCurrentUser", { select: USER_FIELDS }, mode));
    const connectorInstanceId = `linear:agent:${organization.id}:${organization.slug}`;
    if (!ID.test(organization.id) || !ID.test(organization.slug) || !validateId(connectorInstanceId)) return;
    const candidates = new Map<string, { id: string; key: string; name: string }>();
    const keys = new Set<string>();
    const add = ({ id, key, name, url }: { id: string; key: string; name: string; url: string }) => {
      const address = URL.parse(url);
      const [, slug, section, urlKey] = address?.pathname.split("/") ?? [];
      if (
        address?.origin !== "https://linear.app" ||
        slug !== organization.slug ||
        section !== "team" ||
        urlKey?.toLowerCase() !== key.toLowerCase() ||
        !ID.test(key) ||
        !validateId(id) ||
        !teamName(name) ||
        candidates.has(id) ||
        keys.has(key)
      )
        return false;
      keys.add(key);
      candidates.set(id, { id, key, name });
      return true;
    };
    let offset = 0;
    let totalCount: number | undefined;
    let hasMore = true;
    for (let pages = 0; hasMore && pages < MAX_TEAM_PAGES; pages += 1) {
      const { page, teams, totalsDiffer } = decodeTeamSearch(
        await agent.read(
          "ListTeams",
          {
            ...(query !== undefined && { query }),
            ...(offset > 0 && { limit: TEAM_PAGE_SIZE, skip: offset }),
            select: TEAM_SEARCH_FIELDS,
          },
          mode,
        ),
      );
      if (page.offset !== offset || page.count > TEAM_PAGE_SIZE || (page.hasMore && page.count === 0)) return;
      // A list without a search word is taken as the whole workspace, so it refuses more than a search does.
      if (query === undefined && (totalsDiffer || (pages > 0 && page.count === 0))) return;
      offset += page.count;
      hasMore = page.hasMore;
      totalCount ??= page.totalCount;
      if (
        totalCount !== undefined &&
        ((page.totalCount !== undefined && page.totalCount !== totalCount) ||
          (hasMore ? offset >= totalCount : offset !== totalCount))
      )
        return;
      if (!teams.every(add)) return;
    }
    return { organization, connectorInstanceId, teams: [...candidates.values()], hasMore };
  } catch {
    return;
  } finally {
    signal?.removeEventListener("abort", agent.stopReads);
    await agent.dispose();
  }
}

/** Discover a workspace before there is a project or a team allowlist. No ticket reads are available here. */
export async function findLinearTeam(query: string, options: DiscoveryOptions) {
  query = query.normalize("NFC");
  if (!teamName(query)) return DISCOVERY_FAILED;
  const found = await discoverTeams(query, options);
  if (!found) return DISCOVERY_FAILED;
  const { organization, connectorInstanceId, hasMore } = found;
  const wanted = query.toLowerCase();
  // Whoever asked learns only of teams that hold their own words.
  const teams = found.teams.filter(({ key, name }) =>
    [key, name.normalize("NFC")].some((text) => text.toLowerCase().includes(wanted)),
  );
  const isMatch = ({ key, name }: (typeof teams)[number]) =>
    key.toLowerCase() === wanted || name.normalize("NFC").toLowerCase() === wanted;
  const matches = teams.filter(isMatch);
  const [team] = matches;
  if (!hasMore && team && matches.length === 1) {
    const settings = { connector: "connector-linear", connectorInstanceId, allowedTeamIds: [team.id] };
    return { ok: true, organization, team, settings } as const;
  }
  // An unfinished search cannot rule out a second match, so it chooses none and offers what it saw.
  const offered = hasMore ? [...matches, ...teams.filter((team) => !isMatch(team))] : team ? matches : teams;
  return {
    ok: false,
    code: team || hasMore ? "team_ambiguous" : "team_not_found",
    matches: offered.map(({ key, name }) => ({ key, name })),
  } as const;
}

/** All teams of the login's workspace. If `complete` is false, there may be teams that are not in the list. */
export async function listLinearTeams(options: DiscoveryOptions) {
  const found = await discoverTeams(undefined, options);
  if (!found) return DISCOVERY_FAILED;
  const { organization, connectorInstanceId, teams, hasMore } = found;
  return { ok: true, organization, connectorInstanceId, teams, complete: !hasMore } as const;
}

/** Creates a work source bound to one workspace and its allowed teams. */
export function linearAgentWorkSource(
  given: LinearAgentOptions,
): Required<WorkSource> & Required<QueueReader> & { stopReads(): void; dispose(): Promise<void> } {
  // Everything a caller hands in is copied once at the entry, so changing it later changes nothing here.
  const { now = Date.now, run = runAgentProcess, calls, ...settings } = given;
  const options = structuredClone(settings);
  const { organization, allowedTeamIds } = options;
  if (options.instanceId === "") throw new Error("linearAgentWorkSource: instanceId is empty");
  if (![organization.id, organization.slug, options.agent.plugin, options.agent.server].every((v) => ID.test(v))) {
    throw new Error("linearAgentWorkSource: the organization or the integration's name is not valid");
  }
  if (allowedTeamIds.length < 1 || allowedTeamIds.length > 10 || !allowedTeamIds.every((team) => ID.test(team))) {
    throw new Error("linearAgentWorkSource: between 1 and 10 team IDs are needed");
  }
  const agent = linearAgent(options.agent, options.timeoutMs ?? 60_000, now, run, calls);
  const reader = ticketReader(agent, options);
  const readQueue = queueReader(agent, reader, allowedTeamIds);
  const writer = ticketWriter(agent, reader);

  /** A fact that could not be read is unknown, never empty. */
  async function factOr<T>(read: () => Promise<T>): Promise<T | "unknown"> {
    const result = await attempt(read);
    return result.ok ? result.value : "unknown";
  }

  const retrieveTeams = (teams: readonly string[], select: Arguments, mode?: "status") =>
    agent.read(
      "RetrieveEntities",
      {
        entities: teams.map((team) => ({ type: "Team", id: team })),
        selectByType: { Team: select },
      },
      mode,
    );

  const noWebhooks = async () => {
    const reason = "this connector only polls";
    return { ok: false, error: { kind: "unsupported", capability: "webhooks", reason } } as const;
  };

  return {
    capabilities: () => CAPABILITIES,
    effectDeclarations: () => DECLARATIONS,

    async health() {
      let other: string | undefined;
      const result = await attempt(async () => {
        const user = decodeUser(await agent.read("GetCurrentUser", { select: USER_FIELDS }));
        const { id, slug } = user.organization;
        if (id !== organization.id || slug !== organization.slug) {
          // Linear shows the ID nowhere, so this is where a project learns it.
          if (ID.test(id) && ID.test(slug)) other = `other_organization:${id}:${slug}`;
          throw new Fault({
            kind: "scope_violation",
            rule: "organization",
            reason: "the login is for another workspace",
          });
        }
        const teams = decodeTeams(await retrieveTeams(allowedTeamIds, TEAM_FIELDS));
        for (const team of teams) reader.checkWorkspace(team.url);
        const found = teams.map((team) => team.id).toSorted();
        if (found.join() !== allowedTeamIds.toSorted().join()) {
          throw new Fault({ kind: "forbidden", reason: "the login cannot read every allowed team" });
        }
        return user;
      });
      if (!result.ok) return { status: "unavailable", reason: other ?? result.error.kind };
      // The port has no word for a person's login; "service" is the nearest, and the charter says so.
      const actorKind = result.value.role === "app" ? "app" : "service";
      return { status: "ok", workspaceId: organization.id, actorId: result.value.id, actorKind };
    },

    render(destination, payload, labels) {
      try {
        return { ok: true, value: render(...structuredClone([destination, payload, labels] as const)) };
      } catch (error) {
        if (error instanceof Fault) return { ok: false, error: error.error };
        throw error;
      }
    },

    liveFacts: (target) =>
      attempt(async () => {
        const teamId =
          target.kind === "team" ? target.teamId : (await reader.readIssue({ kind: "id", id: target.issueId })).teamId;
        if (!allowedTeamIds.includes(teamId)) throw notFound("team", teamId);
        const [teamVisibility, audience] = await Promise.all([
          factOr(async () => {
            const [team] = decodeTeams(await retrieveTeams([teamId], TEAM_FIELDS));
            if (team?.id !== teamId) throw malformed("the answer is for another team");
            reader.checkWorkspace(team.url);
            return team.private ? "private" : "workspace";
          }),
          factOr(async () => {
            const args = { team: { id: teamId }, limit: 100, select: MEMBER_FIELDS };
            const answer = decodeMembers(await agent.read("ListTeamMembers", args));
            const { members, page, totalCount } = answer;
            if (answer.teamId !== teamId || page.hasMore || totalCount !== members.length) throw malformed("cut list");
            return { memberAccountIds: members.map((member) => member.id), hasGuests: members.some(isGuest) };
          }),
        ]);
        // Linear's agent tools do not list webhooks or integrations.
        return { teamVisibility, audience, integrations: "unknown", checkedAtMs: now() };
      }),

    getIssue: (ref) => attempt(async () => reader.readIssue(structuredClone(ref))),

    instanceId: options.instanceId,
    getIssueFacts: (ids) => attempt(() => reader.readFacts(ids)),
    getBlockerStates: (ids) => attempt(() => reader.readBlockerStates(ids)),

    listIssues: (given) =>
      attempt(async () => {
        const query = structuredClone(given);
        const teams = (query.teamIds ?? allowedTeamIds).map(reader.requireTeam);
        const { projectId, stateIds, markerPrefix, limit } = query;
        if (limit !== undefined && !(Number.isSafeInteger(limit) && limit >= 1 && limit <= 50)) {
          throw invalid("limit", "is not between 1 and 50");
        }
        if (markerPrefix !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/.test(markerPrefix)) {
          throw invalid("markerPrefix", "is not a safe token");
        }
        const filter = {
          ...(markerPrefix === undefined ? {} : reader.markerFilter(markerPrefix)),
          ...(projectId === undefined ? {} : { project: { $is: id(projectId, "projectId") } }),
        };
        const page = await reader.issuePage(teams, filter, skipOf(query.after), query.includeArchived === true, limit);
        const issues = page.issues.filter(
          (issue) =>
            (stateIds === undefined || stateIds.includes(issue.state.id)) &&
            (markerPrefix === undefined ||
              issue.description.replaceAll("\\", "").includes(`factory:key=${markerPrefix}`)),
        );
        return { issues, endCursor: page.next, hasNextPage: page.next !== null };
      }),

    listQueue: (observeIds) => attempt(() => readQueue(observeIds)),

    listWorkflowStates: (teamId) =>
      attempt(async () => {
        if (!allowedTeamIds.includes(teamId)) throw notFound("team", teamId);
        const [team, ...rest] = decodeTeamStates(await retrieveTeams([teamId], TEAM_STATE_FIELDS, "status"));
        if (team === undefined) throw notFound("team", teamId);
        if (rest.length > 0 || team.id !== teamId) throw malformed("the answer is for another team");
        reader.checkWorkspace(team.url);
        return team.issueStates.map(({ id: stateId, name, stateType }) => ({
          id: stateId,
          teamId,
          name,
          category: category(stateType),
        }));
      }),

    authenticateWebhook: noWebhooks,
    resolveWebhookScope: noWebhooks,
    pollChanges: (cursor) =>
      attempt(async () => pollChanges(agent, reader, allowedTeamIds, now, structuredClone(cursor))),

    createIssue: ({ rendered, clientIssueId }) =>
      attempt(async () => writer.createIssue(approved(rendered, "create_issue"), clientIssueId)),
    updateIssue: ({ rendered }) => attempt(async () => writer.updateIssue(approved(rendered, "update_issue"))),
    updateIssueStatus: ({ issueId, stateId, sourceRevision }) =>
      attempt(() => writer.updateIssueStatus(issueId, stateId, sourceRevision)),
    syncIssueStatus: (...args) => attempt(() => writer.syncIssueStatus(...args)),
    createComment: ({ rendered }) => attempt(async () => writer.createComment(approved(rendered, "comment"))),
    createBlockingRelation: ({ issueId, relatedIssueId, clientRelationId }) =>
      attempt(() => writer.createRelation(issueId, relatedIssueId, clientRelationId)),
    probe: (query) => attempt(async () => probe(reader, allowedTeamIds, now, structuredClone(query))),

    stopReads: agent.stopReads,
    dispose: () => agent.dispose(),
  };
}

const isGuest = (member: { readonly role: string }) => member.role === "guest";
