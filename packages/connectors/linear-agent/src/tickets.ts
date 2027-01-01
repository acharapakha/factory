// Reads tickets and comments, keeps them to one workspace and its teams, and turns them into the port's shapes.

import type {
  BlockerState,
  IssueFacts,
  ObjectAuthorshipEvidence,
  UnattributedAuthorshipReason,
  WorkSourceComment,
  WorkSourceIssue,
  WorkSourceIssueRef,
  WorkSourceRelation,
  WorkSourceRelationType,
} from "@acharapakha/factory-ports/work-source";
import type { Arguments, LinearAgent } from "./agent.ts";
import {
  BLOCKER_FIELDS,
  category,
  commentFields,
  decodeBlockerStates,
  decodeComments,
  decodeFacts,
  decodeIssuePage,
  decodeIssues,
  decodeStatus,
  FACT_FIELDS,
  ID,
  ISSUE_FIELDS,
  priorityNumber,
  type RawComments,
  type RawIssue,
  STATUS_FIELDS,
} from "./answers.ts";
import { Fault, invalid, malformed, notFound } from "./fault.ts";
import { hasMarker } from "./markdown.ts";

export interface Scope {
  readonly instanceId: string;
  /** The workspace every answer must come from: its ID, and its name in Linear's web addresses. */
  readonly organization: { readonly id: string; readonly slug: string };
  readonly allowedTeamIds: readonly string[];
}
type Item = { readonly id: string; readonly url: string; readonly trashed: boolean; readonly team: { id: string } };

export const IDENTIFIER = /^[A-Z][A-Z0-9]{0,9}-[1-9]\d{0,8}$/;
/** Whole tickets per list call: a result over the agent's own limit is not returned at all. */
const PAGE_SIZE = 10;
const MAX_PAGES = 20;
const RELATION_TYPES: ReadonlyMap<string, WorkSourceRelationType> = new Map([
  ["blocks", "blocks"],
  ["blockedBy", "blocks"],
  ["related", "related"],
  ["duplicate", "duplicate"],
]);

export function id(value: string, field: string): string {
  if (!ID.test(value)) throw invalid(field, "is not a Linear ID");
  return value;
}

export function ticketReader(agent: LinearAgent, { instanceId, organization, allowedTeamIds }: Scope) {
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
    let threads = 0;
    let current = first;
    for (let pages = 1; ; pages += 1) {
      const { page, items } = current;
      if (page.offset !== threads || page.totalCount !== first.page.totalCount) throw malformed("wrong comment page");
      for (const raw of items) {
        threads += 1;
        for (const item of [raw, ...raw.replies]) {
          if (found.has(item.id)) throw malformed("a comment came twice");
          found.set(item.id, toComment(issueId, item));
        }
      }
      if (!page.hasMore) return [...found.values()];
      if (pages === MAX_PAGES || items.length === 0) throw malformed("too many comments");
      current = await readComments(issueId, threads);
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
    const type = RELATION_TYPES.get(raw.relationType) ?? "unknown";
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

  function currentState(raw: Pick<RawIssue, "stateHistory">) {
    const current = raw.stateHistory.at(-1);
    if (current === undefined || typeof current.endedAt === "number") throw malformed("no current state");
    return current.state;
  }

  /** One read even for tickets with many pages of comments. */
  async function readStatus(issueId: string, mode: "status" | "claimed" = "status") {
    const [item, ...rest] = decodeStatus(
      await agent.read(
        "RetrieveEntities",
        {
          entities: [{ type: "Issue", id: id(issueId, "issueId") }],
          selectByType: { Issue: STATUS_FIELDS },
        },
        mode,
      ),
    );
    if (!item) throw notFound("issue", issueId);
    if (rest.length || item.id !== issueId) throw malformed("the answer is for another ticket");
    if (!inScope(item)) throw notFound("issue", issueId);
    return {
      issueId,
      teamId: item.team.id,
      stateId: id(currentState(item).id, "stateId"),
      archived: item.archivedAt !== null,
    };
  }

  async function toIssue(raw: RawIssue): Promise<WorkSourceIssue> {
    const state = currentState(raw);
    const sourceRevision = new Date(raw.updatedAt).toISOString();
    let reason: UnattributedAuthorshipReason = "edited_unverified";
    if (raw.creator === null) reason = "missing_actor";
    else if (raw.creator.role === "app") reason = "bot_or_delegated";
    return {
      id: raw.id,
      identifier: raw.identifier,
      url: raw.url,
      teamId: raw.team.id,
      ...(raw.project !== null ? { projectId: raw.project.id } : {}),
      ...(raw.projectMilestone !== null ? { milestoneId: raw.projectMilestone.id } : {}),
      title: raw.title,
      description: raw.description ?? "",
      state: {
        id: state.id,
        teamId: raw.team.id,
        name: state.name,
        category: category(state.stateType),
      },
      labelIds: raw.labels.map((label) => label.id),
      labels: raw.labels.map((label) => label.name),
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

  async function readFacts(ids: readonly string[]): Promise<readonly IssueFacts[]> {
    const wanted = new Set(ids);
    if (!wanted.size || wanted.size !== ids.length) throw invalid("ids", "expected distinct ticket IDs");
    const items = decodeFacts(
      await agent.read("RetrieveEntities", {
        entities: ids.map((key) => ({ type: "Issue", id: id(key, "id") })),
        selectByType: { Issue: FACT_FIELDS },
      }),
    );
    for (const item of items) if (!wanted.delete(item.id)) throw malformed("unexpected or repeated ticket");
    for (const missing of wanted) throw notFound("issue", missing);
    for (const item of items) if (!inScope(item)) throw notFound("issue", item.id);
    return items.map((item) => ({
      id: item.id,
      identifier: item.identifier,
      teamId: item.team.id,
      category: category(item.statusType),
      archived: item.archivedAt !== null,
      sourceRevision: new Date(item.updatedAt).toISOString(),
      relations: item.relations.map((relation) => toRelation(item.id, relation)),
    }));
  }

  async function readBlockerStates(ids: readonly string[]): Promise<readonly BlockerState[]> {
    const wanted = new Set(ids);
    if (!wanted.size || wanted.size !== ids.length) throw invalid("ids", "expected distinct ticket IDs");
    const items = decodeBlockerStates(
      await agent.read("RetrieveEntities", {
        entities: ids.map((key) => ({ type: "Issue", id: id(key, "id") })),
        selectByType: { Issue: BLOCKER_FIELDS },
      }),
    );
    const states: BlockerState[] = [];
    for (const item of items) {
      if (!wanted.delete(item.id)) throw malformed("unexpected or repeated ticket");
      checkWorkspace(item.url);
      if (!IDENTIFIER.test(item.identifier)) throw malformed("a ticket without a proper key");
      if (!item.trashed)
        states.push({ id: item.id, identifier: item.identifier, completed: item.statusType === "completed" });
    }
    return states;
  }

  /** A ticket that is missing, deleted or in another team is not told apart. */
  async function readIssue(ref: WorkSourceIssueRef): Promise<WorkSourceIssue> {
    const key = ref.kind === "id" ? id(ref.id, "id") : ref.identifier;
    if (ref.kind === "identifier" && !IDENTIFIER.test(key)) throw invalid("identifier", "is not a ticket key");
    const [item, ...rest] = decodeIssues(
      await agent.read("RetrieveEntities", {
        entities: [{ type: "Issue", id: key }],
        selectByType: { Issue: ISSUE_FIELDS },
      }),
    );
    if (!item) throw notFound("issue", key);
    if (rest.length || item[ref.kind] !== key) throw malformed("the answer is for another ticket");
    if (!inScope(item)) throw notFound("issue", key);
    return toIssue(item);
  }

  // Oldest first: a ticket that changes while pages are read keeps its place.
  const listArguments = (
    teams: readonly string[],
    filter: Arguments,
    skip: number,
    limit: number,
    archived: boolean,
    select: Arguments,
  ) => ({
    view: { type: "All" },
    filter: { team: { $is: teams }, ...filter },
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

  async function issuePage(
    teams: readonly string[],
    filter: Arguments,
    skip: number,
    archived: boolean,
    limit = PAGE_SIZE,
  ) {
    const args = listArguments(teams, filter, skip, Math.min(limit, PAGE_SIZE), archived, ISSUE_FIELDS);
    const { issues, page } = decodeIssuePage(await agent.read("ListIssues", args));
    const next = nextSkip(page, issues.length, skip);
    const wanted = issues.filter((item) => inScope(item) && teams.includes(item.team.id));
    return { issues: await Promise.all(wanted.map(toIssue)), next, total: page.totalCount };
  }

  const markerFilter = (prefix: string): Arguments => ({
    // Linear may store `_` as `\_`, so only the part before any sign is searched; the exact match is made here.
    description: { $contains: `factory:key=${prefix.split(/[^A-Za-z0-9]/)[0]}` },
  });

  async function findByMarker(key: string, teams: readonly string[]): Promise<readonly WorkSourceIssue[]> {
    const read = new Map<string, WorkSourceIssue>();
    const totals = new Set<number | undefined>();
    let next: string | null = "0";
    for (let pages = 0; next !== null; pages += 1) {
      if (pages === MAX_PAGES) throw malformed("too many tickets with this marker");
      const page = await issuePage(teams, markerFilter(key), Number(next), true);
      if (page.issues.some((issue) => read.has(issue.id))) throw malformed("a ticket came twice");
      if (totals.add(page.total).size > 1) throw malformed("the list changed while it was read");
      for (const issue of page.issues) read.set(issue.id, issue);
      next = page.next;
    }
    return [...read.values()].filter(({ description }) => hasMarker(description, key));
  }

  return {
    checkWorkspace,
    requireTeam,
    inScope,
    readIssue,
    readStatus,
    readFacts,
    readBlockerStates,
    listArguments,
    nextSkip,
    issuePage,
    markerFilter,
    findByMarker,
    commentsOf: async (issueId: string) => allComments(issueId, await readComments(issueId, 0)),
  };
}

export type TicketReader = ReturnType<typeof ticketReader>;
