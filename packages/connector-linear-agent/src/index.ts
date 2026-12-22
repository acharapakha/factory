// Linear work-source connector that works through a short-lived headless agent with the owner's integration.

import {
  type ObjectAuthorshipEvidence,
  type PollBatch,
  type PolledChange,
  type RenderedCommentFields,
  type RenderedCreateIssueFields,
  type RenderedUpdateIssueFields,
  type RenderedWorkSourcePayload,
  type UnattributedAuthorshipReason,
  UUID_V4,
  type WorkSource,
  type WorkSourceCapabilities,
  type WorkSourceComment,
  type WorkSourceEffectClass,
  type WorkSourceEffectDeclaration,
  type WorkSourceIssue,
  type WorkSourceIssueRef,
  type WorkSourceProbeConflict,
  type WorkSourceProbeQuery,
  type WorkSourceProbeResult,
  type WorkSourceRelation,
  type WorkSourceRelationType,
} from "@acharapakha/factory-ports/work-source";
import { type AgentSettings, type Arguments, linearAgent, type WriteTool } from "./agent.ts";
import {
  COMMENT_TIME_FIELDS,
  category,
  commentFields,
  decodeComments,
  decodeCommentTimes,
  decodeIssuePage,
  decodeIssues,
  decodeMembers,
  decodeTeamStates,
  decodeTeams,
  decodeUser,
  ISSUE_FIELDS,
  MEMBER_FIELDS,
  priorityNumber,
  type RawComments,
  type RawIssue,
  TEAM_FIELDS,
  TEAM_STATE_FIELDS,
  USER_FIELDS,
} from "./answers.ts";
import { attempt, Fault, invalid, malformed, unsupported } from "./fault.ts";
import { type AgentProcess, runAgentProcess } from "./process.ts";
import { approved, hasMarker, render, sameText } from "./render.ts";

export type { AgentSettings } from "./agent.ts";
export type { AgentCommand, AgentProcess, AgentReply } from "./process.ts";

export interface LinearAgentOptions {
  readonly instanceId: string;
  /** The workspace every answer must come from: its ID, and its name in Linear's web addresses. */
  readonly organization: { readonly id: string; readonly slug: string };
  readonly allowedTeamIds: readonly string[];
  /** The Claude Code executable, and the plugin folder that carries the owner's Linear integration. */
  readonly agent: AgentSettings;
  /** Deadline of one agent process. */
  readonly timeoutMs?: number;
  readonly now?: () => number;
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

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const IDENTIFIER = /^[A-Z][A-Z0-9]{0,9}-[1-9]\d{0,8}$/;
const CURSOR = /^\d{1,7}$/;
/** Whole tickets per list call: a result over the agent's own limit is not returned at all. */
const PAGE_SIZE = 10;
const SCAN_SIZE = 50;
const MAX_PAGES = 20;
const OVERLAP_MS = 5_000;

type Wanted = Partial<Omit<RenderedCreateIssueFields, "kind" | "milestoneId">> & { milestoneId?: string | null };
type Item = { readonly id: string; readonly url: string; readonly trashed: boolean; readonly team: { id: string } };

function id(value: string, field: string): string {
  if (!ID.test(value)) throw invalid(field, "is not a Linear ID");
  return value;
}
const notFound = (resource: "issue" | "team", missing: string) =>
  new Fault({ kind: "not_found", resource, id: missing });
const conflict = (resource: "issue" | "relation", message: string) =>
  new Fault({ kind: "conflict", resource, message });
const unclear = (operation: string, reason: string) => new Fault({ kind: "ambiguous_uncertain", operation, reason });

/** Names the wanted fields that the ticket does not have. */
function differences(issue: WorkSourceIssue, wanted: Wanted): string[] {
  const sorted = (ids: readonly string[]) => ids.toSorted().join();
  const same: Readonly<Record<string, boolean>> = {
    title: wanted.title === undefined || issue.title.trim() === wanted.title.trim(),
    description: wanted.description === undefined || sameText(issue.description) === sameText(wanted.description),
    stateId: wanted.stateId === undefined || issue.state.id === wanted.stateId,
    labelIds: wanted.labelIds === undefined || sorted(issue.labelIds) === sorted(wanted.labelIds),
    milestoneId: wanted.milestoneId === undefined || (issue.milestoneId ?? null) === wanted.milestoneId,
    priority: wanted.priority === undefined || issue.priority === wanted.priority,
    projectId: wanted.projectId === undefined || issue.projectId === wanted.projectId,
  };
  return Object.keys(same).filter((field) => same[field] === false);
}

const receiptOf = (issue: WorkSourceIssue) => ({
  issueId: issue.id,
  identifier: issue.identifier,
  teamId: issue.teamId,
  sourceRevision: issue.sourceRevision,
  updatedAtMs: issue.updatedAtMs,
});

/** Creates a work source bound to one workspace and its allowed teams. */
export function linearAgentWorkSource(options: LinearAgentOptions): WorkSource & { dispose(): Promise<void> } {
  const { instanceId, organization, allowedTeamIds } = options;
  if (instanceId === "") throw new Error("linearAgentWorkSource: instanceId is empty");
  if (![organization.id, organization.slug, options.agent.plugin, options.agent.server].every((v) => ID.test(v))) {
    throw new Error("linearAgentWorkSource: the organization or the integration's name is not valid");
  }
  if (allowedTeamIds.length < 1 || allowedTeamIds.length > 10 || !allowedTeamIds.every((team) => ID.test(team))) {
    throw new Error("linearAgentWorkSource: between 1 and 10 team IDs are needed");
  }
  const now = options.now ?? Date.now;
  const agent = linearAgent(options.agent, options.timeoutMs ?? 60_000, now, options.run ?? runAgentProcess);

  function checkWorkspace(url: string) {
    const parsed = URL.canParse(url) ? new URL(url) : null;
    if (parsed?.origin !== "https://linear.app" || parsed.pathname.split("/")[1] !== organization.slug) {
      throw new Fault({
        kind: "scope_violation",
        rule: "organization",
        reason: "the answer is from another workspace",
      });
    }
  }
  function requireTeam(teamId: string): string {
    if (allowedTeamIds.includes(teamId)) return teamId;
    throw new Fault({ kind: "scope_violation", rule: "allowed_teams", reason: "the team is not allowed" });
  }
  function inScope(item: Item): boolean {
    checkWorkspace(item.url);
    return !item.trashed && allowedTeamIds.includes(item.team.id);
  }

  // This login shows who made something at most, never who changed it, so nothing is ever attributed.
  const unattributed = (
    objectKind: "issue" | "comment",
    sourceObjectId: string,
    sourceRevision: string,
    unattributedReason: UnattributedAuthorshipReason,
  ): ObjectAuthorshipEvidence => ({
    connectorInstanceId: instanceId,
    sourceObjectId,
    objectKind,
    sourceRevision,
    verdict: "unattributed",
    unattributedReason,
  });

  function toComment(issueId: string, raw: RawComments["items"][number]["replies"][number]): WorkSourceComment {
    const edited = raw.updatedAt > raw.createdAt;
    const sourceRevision = new Date(raw.updatedAt).toISOString();
    const foreign = raw.botActor !== null || raw.onBehalfOf !== null || raw.author?.role === "app";
    let reason: UnattributedAuthorshipReason = "edited_unverified";
    if (edited) reason = "comment_edited";
    else if (foreign) reason = "bot_or_delegated";
    else if (raw.author === null) reason = "missing_actor";
    return {
      id: raw.id,
      issueId,
      body: raw.body ?? "",
      createdAtMs: raw.createdAt,
      updatedAtMs: raw.updatedAt,
      editedAtMs: edited ? raw.updatedAt : null,
      sourceRevision,
      authorship: unattributed("comment", raw.id, sourceRevision, reason),
    };
  }

  /** Reads the pages that follow `first`, and puts replies next to the comments they answer. */
  async function allComments(issueId: string, first: RawComments): Promise<readonly WorkSourceComment[]> {
    const found = new Map<string, WorkSourceComment>();
    let current = first;
    for (let pages = 1; ; pages += 1) {
      for (const raw of current.items) {
        for (const item of [raw, ...raw.replies]) found.set(item.id, toComment(issueId, item));
      }
      if (!current.page.hasMore) return [...found.values()];
      if (pages === MAX_PAGES || current.items.length === 0) throw malformed("too many comments");
      current = await readComments(issueId, current.page.offset + current.items.length);
    }
  }

  async function readComments(issueId: string, offset: number): Promise<RawComments> {
    const [item, ...rest] = decodeComments(
      await agent.read("RetrieveEntities", {
        entities: [{ type: "Issue", id: issueId }],
        selectByType: { Issue: commentFields(offset) },
      }),
    );
    if (item === undefined) throw notFound("issue", issueId);
    if (rest.length > 0 || item.id !== issueId) throw malformed("the answer is for another ticket");
    if (!inScope(item)) throw notFound("issue", issueId);
    return item.comments;
  }

  function toRelation(issueId: string, raw: RawIssue["relations"][number]): WorkSourceRelation {
    const forward = raw.direction === "outbound";
    if (!forward && raw.direction !== "inbound") throw malformed("unknown relation direction");
    const types: Readonly<Record<string, WorkSourceRelationType>> = {
      blocks: "blocks",
      blockedBy: "blocks",
      related: "related",
      duplicate: "duplicate",
    };
    const type = types[raw.relationType] ?? "unknown";
    if (type === "blocks" && forward !== (raw.relationType === "blocks")) throw malformed("unclear relation direction");
    const [from, to] = forward ? [issueId, raw.issue.id] : [raw.issue.id, issueId];
    // Linear's agent tools return no relation ID. The pair and the type name the edge.
    return {
      id: `${from}:${type}:${to}`,
      direction: forward ? "forward" : "inverse",
      type,
      issueId: from,
      relatedIssueId: to,
    };
  }

  async function toIssue(raw: RawIssue): Promise<WorkSourceIssue> {
    const current = raw.stateHistory.at(-1);
    if (current === undefined || typeof current.endedAt === "number") throw malformed("no current state");
    const sourceRevision = new Date(raw.updatedAt).toISOString();
    let reason: UnattributedAuthorshipReason = "edited_unverified";
    if (raw.creator === null) reason = "missing_actor";
    else if (raw.creator.role === "app") reason = "bot_or_delegated";
    return {
      id: raw.id,
      identifier: raw.identifier,
      teamId: raw.team.id,
      ...(raw.project !== null ? { projectId: raw.project.id } : {}),
      ...(raw.projectMilestone !== null ? { milestoneId: raw.projectMilestone.id } : {}),
      title: raw.title,
      description: raw.description ?? "",
      state: {
        id: current.state.id,
        teamId: raw.team.id,
        name: current.state.name,
        category: category(current.state.stateType),
      },
      labelIds: raw.labels.map((label) => label.id),
      priority: priorityNumber(raw.priority),
      archived: raw.archivedAt !== null,
      createdAtMs: raw.createdAt,
      updatedAtMs: raw.updatedAt,
      sourceRevision,
      authorship: unattributed("issue", raw.id, sourceRevision, reason),
      comments: await allComments(raw.id, raw.comments),
      relations: raw.relations.map((relation) => toRelation(raw.id, relation)),
    };
  }

  /** Reads tickets by reference. A ticket that is missing, deleted or in another team is not told apart. */
  async function readIssues(...refs: readonly WorkSourceIssueRef[]): Promise<WorkSourceIssue[]> {
    const keys = refs.map((ref) => {
      if (ref.kind === "id") return id(ref.id, "id");
      if (!IDENTIFIER.test(ref.identifier)) throw invalid("identifier", "is not a ticket key");
      return ref.identifier;
    });
    const items = decodeIssues(
      await agent.read("RetrieveEntities", {
        entities: keys.map((key) => ({ type: "Issue", id: key })),
        selectByType: { Issue: ISSUE_FIELDS },
      }),
    );
    const known = (item: RawIssue) =>
      refs.some((ref) => (ref.kind === "id" ? ref.id === item.id : ref.identifier === item.identifier));
    if (items.length > refs.length || !items.every(known)) throw malformed("the answer is for another ticket");
    return Promise.all(
      refs.map((ref, index) => {
        const item = items.find((raw) => (ref.kind === "id" ? raw.id === ref.id : raw.identifier === ref.identifier));
        if (item === undefined || !inScope(item)) throw notFound("issue", keys[index] ?? "");
        return toIssue(item);
      }),
    );
  }
  async function readIssue(ref: WorkSourceIssueRef): Promise<WorkSourceIssue> {
    const [issue] = await readIssues(ref);
    if (issue === undefined) throw notFound("issue", "");
    return issue;
  }

  // Oldest first: a ticket that changes while pages are read keeps its place.
  const listArguments = (filter: Arguments, skip: number, limit: number, archived: boolean, select: Arguments) => ({
    view: { type: "All" },
    filter,
    orderBy: "createdAt",
    orderDirection: "ASC",
    archiveMode: archived ? "all" : "active",
    skip,
    limit,
    select,
  });
  function nextSkip(page: { offset: number; hasMore: boolean }, received: number, skip: number): string | null {
    if (page.offset !== skip || (page.hasMore && received === 0))
      throw malformed("another page than the one asked for");
    return page.hasMore ? String(skip + received) : null;
  }

  async function issuePage(filter: Arguments, skip: number, archived: boolean, limit = PAGE_SIZE) {
    const args = listArguments(filter, skip, Math.min(limit, PAGE_SIZE), archived, ISSUE_FIELDS);
    const { issues, page } = decodeIssuePage(await agent.read("ListIssues", args));
    const next = nextSkip(page, issues.length, skip);
    return { issues: await Promise.all(issues.filter(inScope).map(toIssue)), next };
  }

  const markerFilter = (teams: readonly string[], prefix: string): Arguments => ({
    team: { $is: teams },
    // Linear may store `_` as `\_`, so only the part before it is searched; the exact match is made here.
    description: { $contains: `factory:key=${prefix.split("_")[0]}` },
  });

  async function findByMarker(key: string, teams: readonly string[]): Promise<WorkSourceIssue[]> {
    const found: WorkSourceIssue[] = [];
    let next: string | null = "0";
    for (let pages = 0; next !== null; pages += 1) {
      if (pages === MAX_PAGES) throw malformed("too many tickets with this marker");
      const page = await issuePage(markerFilter(teams, key), Number(next), true);
      found.push(...page.issues.filter(({ description }) => hasMarker(description, key)));
      next = page.next;
    }
    return found;
  }

  /**
   * Looks, writes once and looks again. `look` returns the receipt when the wanted state is there, or undefined.
   * Whatever is unclear once the write may have been sent is ambiguous, and is never sent again.
   */
  async function writeOnce<T, S>(
    operation: string,
    look: () => Promise<{ receipt: T | undefined; seen: S }>,
    dispatch: (seen: S) => readonly [WriteTool, Arguments],
  ): Promise<T> {
    let before: { receipt: T | undefined; seen: S };
    try {
      before = await look();
    } catch (error) {
      if (error instanceof Fault && error.error.kind === "malformed_payload") {
        throw unclear(operation, "the state before the write is unclear; nothing was sent");
      }
      throw error;
    }
    if (before.receipt !== undefined) return before.receipt;
    const [tool, args] = dispatch(before.seen);
    let after: T | undefined;
    try {
      await agent.write(tool, args);
      after = (await look()).receipt;
    } catch (error) {
      const kind = error instanceof Fault ? error.error.kind : "unknown";
      throw unclear(operation, `the write was sent and not confirmed: ${kind}`);
    }
    if (after === undefined) throw unclear(operation, "the write was sent and its effect was not found");
    return after;
  }

  function requireMarker(markerKey: string | undefined): string {
    if (markerKey !== undefined) return markerKey;
    throw invalid("markerKey", "is needed: without it a lost write cannot be found again");
  }
  function noClientId(value: string | undefined, field: string) {
    if (value === undefined) return;
    if (!UUID_V4.test(value)) throw invalid(field, "is not a lowercase UUIDv4");
    throw unsupported("clientSuppliedIds", "Linear's agent tools choose the ID");
  }

  const createIssue = (fields: RenderedCreateIssueFields) => {
    const team = requireTeam(fields.teamId);
    const marker = requireMarker(fields.markerKey);
    let sent = false;
    return writeOnce(
      "createIssue",
      async () => {
        const found = await findByMarker(marker, [team]);
        const [issue] = found;
        if (issue === undefined) return { receipt: undefined, seen: null };
        const different = found.length > 1 ? ["markerKey"] : differences(issue, fields);
        if (different.length === 0) return { receipt: receiptOf(issue), seen: null };
        if (sent) return { receipt: undefined, seen: null };
        throw conflict("issue", `a ticket with this marker differs in ${different.join(", ")}`);
      },
      () => {
        sent = true;
        return [
          "CreateIssue",
          {
            team: { id: team },
            title: fields.title,
            description: fields.description,
            ...(fields.stateId !== undefined ? { state: { id: id(fields.stateId, "stateId") } } : {}),
            ...(fields.labelIds?.length
              ? { labels: fields.labelIds.map((label) => ({ id: id(label, "labelIds") })) }
              : {}),
            ...(fields.milestoneId !== undefined ? { milestone: { id: id(fields.milestoneId, "milestoneId") } } : {}),
            ...(fields.priority !== undefined ? { priority: fields.priority } : {}),
            ...(fields.projectId !== undefined ? { project: { id: id(fields.projectId, "projectId") } } : {}),
          },
        ];
      },
    );
  };

  const changeIssue = (operation: string, issueId: string, wanted: Wanted) =>
    writeOnce(
      operation,
      async () => {
        const issue = await readIssue({ kind: "id", id: issueId });
        return { receipt: differences(issue, wanted).length === 0 ? receiptOf(issue) : undefined, seen: issue };
      },
      (issue) => {
        const changed = differences(issue, wanted);
        const { labelIds = issue.labelIds, milestoneId } = wanted;
        const labels = [
          { type: "add", ids: labelIds.filter((label) => !issue.labelIds.includes(label)) },
          { type: "remove", ids: issue.labelIds.filter((label) => !labelIds.includes(label)) },
        ].filter(({ ids }) => ids.length > 0);
        const milestone =
          milestoneId === null || milestoneId === undefined ? null : { id: id(milestoneId, "milestoneId") };
        return [
          "UpdateIssue",
          {
            issue: { id: issueId },
            ...(changed.includes("title") ? { title: wanted.title } : {}),
            ...(changed.includes("description") ? { description: wanted.description } : {}),
            ...(changed.includes("stateId") ? { state: { id: wanted.stateId } } : {}),
            ...(changed.includes("labelIds") ? { labels } : {}),
            ...(changed.includes("milestoneId") ? { milestone } : {}),
            ...(changed.includes("priority") ? { priority: wanted.priority } : {}),
          },
        ];
      },
    );

  const updateIssue = ({ kind: _kind, issueId, markerKey: _marker, ...wanted }: RenderedUpdateIssueFields) => {
    if (Object.keys(wanted).length === 0) throw invalid("rendered", "changes nothing");
    for (const label of wanted.labelIds ?? []) id(label, "labelIds");
    return changeIssue("updateIssue", id(issueId, "issueId"), wanted);
  };

  const createComment = (fields: RenderedCommentFields) => {
    const marker = requireMarker(fields.markerKey);
    const issueId = id(fields.issueId, "issueId");
    let sent = false;
    return writeOnce(
      "createComment",
      async () => {
        const issue = await readIssue({ kind: "id", id: issueId });
        const found = issue.comments.filter(({ body }) => hasMarker(body, marker));
        const [comment] = found;
        if (comment === undefined) return { receipt: undefined, seen: null };
        if (found.length === 1 && sameText(comment.body) === sameText(fields.body)) {
          const { id: commentId, sourceRevision, updatedAtMs } = comment;
          return { receipt: { commentId, issueId, sourceRevision, updatedAtMs }, seen: null };
        }
        if (sent) return { receipt: undefined, seen: null };
        throw conflict("issue", "another comment has this marker");
      },
      () => {
        sent = true;
        return ["PostComment", { body: fields.body, target: { type: "Issue", id: issueId } }];
      },
    );
  };

  function between(issue: WorkSourceIssue, relatedIssueId: string) {
    const all = issue.relations.filter(
      (edge) => edge.issueId === relatedIssueId || edge.relatedIssueId === relatedIssueId,
    );
    return { wanted: all.find((edge) => edge.type === "blocks" && edge.direction === "forward"), other: all[0] };
  }

  const createRelation = (issueId: string, relatedIssueId: string) =>
    writeOnce(
      "createBlockingRelation",
      async () => {
        const [issue] = await readIssues({ kind: "id", id: issueId }, { kind: "id", id: relatedIssueId });
        if (issue === undefined) throw notFound("issue", issueId);
        const { wanted, other } = between(issue, relatedIssueId);
        if (wanted !== undefined) {
          return {
            receipt: { relationId: wanted.id, issueId, relatedIssueId, relationType: "blocks" as const },
            seen: null,
          };
        }
        if (other !== undefined) throw conflict("relation", "the tickets are already related in another way");
        return { receipt: undefined, seen: null };
      },
      () => ["UpdateIssue", { issue: { id: issueId }, issueRelations: [{ isBlocking: relatedIssueId }] }],
    );

  async function probe(query: WorkSourceProbeQuery): Promise<WorkSourceProbeResult> {
    const absent = (): WorkSourceProbeResult => ({ variant: "absent", authoritative: false, observedAtMs: now() });
    const present = (targetId: string, found?: WorkSourceProbeConflict): WorkSourceProbeResult =>
      found === undefined
        ? { variant: "present_matching", targetId, observedAtMs: now() }
        : { variant: "present_conflicting", targetId, observedAtMs: now(), conflict: found };
    const fieldConflict = (fields: readonly string[]): WorkSourceProbeConflict | undefined =>
      fields.length === 0 ? undefined : { kind: "fields", fields, reason: "the ticket has other values" };
    const forIssue = (rendered: RenderedWorkSourcePayload) => {
      if (rendered.targetRef !== ("issueId" in query ? query.issueId : undefined)) {
        throw invalid("expectedRendered", "is for another ticket");
      }
      return rendered;
    };

    switch (query.kind) {
      case "issue": {
        const wanted = query.expectedRendered && approved(query.expectedRendered, "create_issue");
        const teams = query.teamId === undefined ? allowedTeamIds : [requireTeam(query.teamId)];
        let found: WorkSourceIssue[];
        if (query.mappedExternalId !== undefined) {
          found = [await readIssue({ kind: "id", id: query.mappedExternalId })];
        } else if (query.markerKey !== undefined) {
          found = await findByMarker(query.markerKey, teams);
        } else if (query.clientIssueId !== undefined) {
          throw unsupported("clientSuppliedIds", "Linear's agent tools choose the ID");
        } else {
          throw invalid("query", "needs a ticket ID or a marker");
        }
        const [issue] = found;
        if (issue === undefined) return absent();
        if (found.length > 1) return present(issue.id, fieldConflict(["markerKey"]));
        return present(issue.id, fieldConflict(differences(issue, wanted ?? {})));
      }
      case "issue_state": {
        const fields =
          query.expectedRendered && approved(forIssue(query.expectedRendered), "update_issue", "update_status");
        const issue = await readIssue({ kind: "id", id: query.issueId });
        const stateId = query.expectedStateId;
        const different = [
          ...differences(issue, fields ?? {}),
          ...differences(issue, stateId === undefined ? {} : { stateId }),
        ];
        return present(issue.id, fieldConflict([...new Set(different)]));
      }
      case "comment": {
        const wanted = query.expectedRendered && approved(forIssue(query.expectedRendered), "comment");
        if (wanted !== undefined && wanted.markerKey !== query.markerKey) {
          throw invalid("expectedRendered", "has another marker");
        }
        const issue = await readIssue({ kind: "id", id: query.issueId });
        const found = issue.comments.filter(({ body }) => hasMarker(body, query.markerKey));
        const [comment] = found;
        if (comment === undefined) return absent();
        if (found.length > 1) return present(comment.id, fieldConflict(["markerKey"]));
        const same = wanted === undefined || sameText(wanted.body) === sameText(comment.body);
        return present(comment.id, fieldConflict(same ? [] : ["body"]));
      }
      case "blocking_relation": {
        const issue = await readIssue({ kind: "id", id: query.issueId });
        const { wanted, other } = between(issue, id(query.relatedIssueId, "relatedIssueId"));
        if (wanted !== undefined) return present(wanted.id);
        if (other === undefined) return absent();
        const { id: relationId, direction, type: relationType } = other;
        return present(relationId, { kind: "relation", relationId, direction, relationType });
      }
    }
  }

  async function pollChanges(cursor: Parameters<WorkSource["pollChanges"]>[0]): Promise<PollBatch> {
    const { watermarkMs } = cursor;
    if (!Number.isSafeInteger(watermarkMs) || watermarkMs < 0) throw invalid("watermarkMs", "is not a time");
    const window = cursor.inProgress ?? {
      windowStartMs: Math.max(0, watermarkMs - OVERLAP_MS),
      windowEndMs: Math.max(now(), watermarkMs),
      phase: "issues",
      endCursor: null,
    };
    const { windowStartMs, windowEndMs, phase } = window;
    if (![windowStartMs, windowEndMs].every((ms) => Number.isSafeInteger(ms) && ms >= 0)) {
      throw invalid("inProgress", "is not a window");
    }
    const skip = skipOf(window.endCursor);
    const inWindow = (ms: number) => ms >= windowStartMs && ms <= windowEndMs;
    const changes: PolledChange[] = [];
    let next: string | null;

    if (phase === "issues") {
      // Linear filters by day, so the exact window is applied here.
      const updatedAt = { $after: new Date(windowStartMs).toISOString().slice(0, 10) };
      const page = await issuePage({ team: { $is: allowedTeamIds }, updatedAt }, skip, true);
      next = page.next;
      for (const issue of page.issues.filter(({ updatedAtMs }) => inWindow(updatedAtMs))) {
        const { id: issueId, updatedAtMs: observedAtMs } = issue;
        changes.push({ kind: "issue", sourceEventId: `poll:issue:${issueId}:${observedAtMs}`, observedAtMs, issue });
      }
    } else {
      // Nothing says that a comment moves its ticket's time, so the comment times of every ticket are read.
      const filter = { team: { $is: allowedTeamIds } };
      const args = listArguments(filter, skip, SCAN_SIZE, true, COMMENT_TIME_FIELDS);
      const { issues, page } = decodeCommentTimes(await agent.read("ListIssues", args));
      next = nextSkip(page, issues.length, skip);
      for (const { id: issueId, team, comments } of issues.filter(inScope)) {
        const times = comments.items.flatMap((item) => [item, ...item.replies]);
        if (!comments.page.hasMore && !times.some(({ updatedAt }) => inWindow(updatedAt))) continue;
        for (const comment of await allComments(issueId, await readComments(issueId, 0))) {
          const { id: commentId, updatedAtMs: observedAtMs } = comment;
          if (!inWindow(observedAtMs)) continue;
          const sourceEventId = `poll:comment:${commentId}:${observedAtMs}` as const;
          changes.push({ kind: "comment", sourceEventId, observedAtMs, issueId, teamId: team.id, comment });
        }
      }
    }
    if (next === null && phase === "comments") {
      return { changes, nextCursor: { watermarkMs: windowEndMs }, windowCompleted: true };
    }
    const nextPhase = next === null ? "comments" : phase;
    const inProgress = { windowStartMs, windowEndMs, phase: nextPhase, endCursor: next } as const;
    return { changes, nextCursor: { watermarkMs, inProgress }, windowCompleted: false };
  }

  function skipOf(cursor: string | null | undefined): number {
    if (cursor === null || cursor === undefined) return 0;
    if (!CURSOR.test(cursor)) throw invalid("cursor", "is not one of this connector's cursors");
    return Number(cursor);
  }

  /** A fact that could not be read is unknown, never empty. */
  async function factOr<T>(read: () => Promise<T>): Promise<T | "unknown"> {
    const result = await attempt(read);
    return result.ok ? result.value : "unknown";
  }

  const retrieveTeams = (teams: readonly string[], select: Arguments) =>
    agent.read("RetrieveEntities", {
      entities: teams.map((team) => ({ type: "Team", id: team })),
      selectByType: { Team: select },
    });

  const noWebhooks = async () => {
    const reason = "this connector only polls";
    return { ok: false, error: { kind: "unsupported", capability: "webhooks", reason } } as const;
  };

  return {
    capabilities: () => CAPABILITIES,
    effectDeclarations: () => DECLARATIONS,

    async health() {
      const result = await attempt(async () => {
        const user = decodeUser(await agent.read("GetCurrentUser", { select: USER_FIELDS }));
        if (user.organization.id !== organization.id || user.organization.slug !== organization.slug) {
          throw new Fault({
            kind: "scope_violation",
            rule: "organization",
            reason: "the login is for another workspace",
          });
        }
        const teams = decodeTeams(await retrieveTeams(allowedTeamIds, TEAM_FIELDS));
        if (!allowedTeamIds.every((team) => teams.some((found) => found.id === team))) {
          throw new Fault({ kind: "forbidden", reason: "the login cannot read every allowed team" });
        }
        return user;
      });
      if (!result.ok) return { status: "unavailable", reason: result.error.kind };
      // The port has no word for a person's login; "service" is the nearest, and the charter says so.
      const actorKind = result.value.role === "app" ? "app" : "service";
      return { status: "ok", workspaceId: organization.id, actorId: result.value.id, actorKind };
    },

    render(destination, payload, labels) {
      try {
        return { ok: true, value: render(destination, payload, labels) };
      } catch (error) {
        if (error instanceof Fault) return { ok: false, error: error.error };
        throw error;
      }
    },

    liveFacts: (target) =>
      attempt(async () => {
        const teamId =
          target.kind === "team" ? target.teamId : (await readIssue({ kind: "id", id: target.issueId })).teamId;
        if (!allowedTeamIds.includes(teamId)) throw notFound("team", teamId);
        const [teamVisibility, audience] = await Promise.all([
          factOr(async () => {
            const [team] = decodeTeams(await retrieveTeams([teamId], TEAM_FIELDS));
            if (team?.id !== teamId) throw malformed("the answer is for another team");
            checkWorkspace(team.url);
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

    getIssue: (ref) => attempt(() => readIssue(ref)),

    listIssues: (query) =>
      attempt(async () => {
        const teams = (query.teamIds ?? allowedTeamIds).map(requireTeam);
        const { projectId, stateIds, markerPrefix, limit } = query;
        if (limit !== undefined && !(Number.isSafeInteger(limit) && limit >= 1 && limit <= 50)) {
          throw invalid("limit", "is not between 1 and 50");
        }
        if (markerPrefix !== undefined && !/^[A-Za-z0-9._:-]{1,128}$/.test(markerPrefix)) {
          throw invalid("markerPrefix", "is not a safe token");
        }
        const filter = {
          ...(markerPrefix === undefined ? { team: { $is: teams } } : markerFilter(teams, markerPrefix)),
          ...(projectId === undefined ? {} : { project: { $is: id(projectId, "projectId") } }),
        };
        const page = await issuePage(filter, skipOf(query.after), query.includeArchived === true, limit);
        const issues = page.issues.filter(
          (issue) =>
            (stateIds === undefined || stateIds.includes(issue.state.id)) &&
            (markerPrefix === undefined || sameText(issue.description).includes(`factory:key=${markerPrefix}`)),
        );
        return { issues, endCursor: page.next, hasNextPage: page.next !== null };
      }),

    listWorkflowStates: (teamId) =>
      attempt(async () => {
        if (!allowedTeamIds.includes(teamId)) throw notFound("team", teamId);
        const [team, ...rest] = decodeTeamStates(await retrieveTeams([teamId], TEAM_STATE_FIELDS));
        if (team === undefined) throw notFound("team", teamId);
        if (rest.length > 0 || team.id !== teamId) throw malformed("the answer is for another team");
        checkWorkspace(team.url);
        return team.issueStates.map(({ id: stateId, name, stateType }) => ({
          id: stateId,
          teamId,
          name,
          category: category(stateType),
        }));
      }),

    authenticateWebhook: noWebhooks,
    resolveWebhookScope: noWebhooks,
    pollChanges: (cursor) => attempt(() => pollChanges(cursor)),

    createIssue: ({ rendered, clientIssueId }) =>
      attempt(async () => {
        const fields = approved(rendered, "create_issue");
        noClientId(clientIssueId, "clientIssueId");
        return createIssue(fields);
      }),
    updateIssue: ({ rendered }) => attempt(async () => updateIssue(approved(rendered, "update_issue"))),
    updateIssueStatus: ({ issueId, stateId }) =>
      attempt(async () =>
        changeIssue("updateIssueStatus", id(issueId, "issueId"), { stateId: id(stateId, "stateId") }),
      ),
    createComment: ({ rendered }) => attempt(async () => createComment(approved(rendered, "comment"))),
    createBlockingRelation: ({ issueId, relatedIssueId, clientRelationId }) =>
      attempt(async () => {
        id(issueId, "issueId");
        id(relatedIssueId, "relatedIssueId");
        if (issueId === relatedIssueId) throw invalid("relatedIssueId", "is the same ticket");
        noClientId(clientRelationId, "clientRelationId");
        return createRelation(issueId, relatedIssueId);
      }),
    probe: (query) => attempt(() => probe(query)),

    dispose: () => agent.dispose(),
  };
}

const isGuest = (member: { readonly role: string }) => member.role === "guest";
