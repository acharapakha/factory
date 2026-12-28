import type {
  CodeHostAuthorId,
  CodeHostRepo,
  CodeHostResult,
  GitObjectId,
  RevisionAuthorship,
} from "@acharapakha/factory-ports/code-host";
import { matchesFullName, type OpenReadSession } from "./facts.ts";
import { invalid, ok, record, unavailable } from "./http.ts";
import { malformed, readWith, sha, timestamp } from "./pr-read.ts";

const ASSOCIATIONS = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
  "CONTRIBUTOR",
  "FIRST_TIME_CONTRIBUTOR",
  "FIRST_TIMER",
  "MANNEQUIN",
  "NONE",
] as const;

export interface ReviewComment {
  readonly commentId: string;
  readonly body: string;
  /** Who GitHub names as the writer. Null for a deleted account. `authorship` says whether the text is theirs. */
  readonly authorId: CodeHostAuthorId | null;
  readonly authorAssociation: (typeof ASSOCIATIONS)[number];
  /** The commit the comment was written on. Null if GitHub no longer has it. */
  readonly commitSha: GitObjectId | null;
  readonly createdAtIso: string;
  readonly authorship: RevisionAuthorship;
}

export interface ReviewThread {
  readonly threadId: string;
  readonly resolved: boolean;
  readonly outdated: boolean;
  readonly path: string;
  /** Null if the thread has no line in the present diff. */
  readonly line: number | null;
  readonly comments: readonly ReviewComment[];
}

// GitHub refuses a query that can reach more than 500,000 entries. These sizes can reach about 255,000.
const ACCOUNT = `__typename
  ... on User { databaseId }
  ... on Bot { databaseId }
  ... on Organization { databaseId }
  ... on Mannequin { databaseId }`;
const QUERY = `query ($owner: String!, $name: String!, $number: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    pullRequest(number: $number) {
      reviewThreads(first: 50, after: $cursor) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated path line
          comments(first: 100) {
            totalCount
            pageInfo { hasNextPage }
            nodes {
              fullDatabaseId body authorAssociation createdAt lastEditedAt
              originalCommit { oid }
              author { ${ACCOUNT} }
              editor { ${ACCOUNT} }
              userContentEdits(first: 50) {
                totalCount
                pageInfo { hasNextPage }
                nodes { editor { ${ACCOUNT} } }
              }
            }
          }
        }
      }
    }
  }
}`;
const MAX_THREAD_PAGES = 20;

const incomplete = () => unavailable("Incomplete pagination");

function connection(value: unknown) {
  if (!record(value) || !record(value.pageInfo) || !Array.isArray(value.nodes)) return;
  const { totalCount } = value;
  const { hasNextPage, endCursor } = value.pageInfo;
  if (typeof totalCount !== "number" || !Number.isSafeInteger(totalCount) || typeof hasNextPage !== "boolean") return;
  const nodes: unknown[] = value.nodes;
  return { totalCount, hasNextPage, endCursor, nodes };
}

/** Null if GitHub names no account, undefined if the answer can't be understood. */
function accountId(actor: unknown): CodeHostAuthorId | null | undefined {
  if (actor === null) return null;
  if (!record(actor)) return;
  const { databaseId } = actor;
  if (databaseId === undefined || databaseId === null) return null;
  return typeof databaseId === "number" && Number.isSafeInteger(databaseId) && databaseId > 0
    ? `github:user:${databaseId}`
    : undefined;
}

/**
 * Whether the author alone wrote the present text. `editor` names only the last person, so every entry of the edit
 * history has to name the author too. Null if the answer contradicts itself.
 */
function editedOnlyBy(author: CodeHostAuthorId, comment: Record<string, unknown>) {
  const { lastEditedAt, editor, userContentEdits } = comment;
  const neverEdited = lastEditedAt === null && editor === null;
  if (userContentEdits === null) return neverEdited ? true : "missing_edit_history";
  const edits = connection(userContentEdits);
  if (!edits) return null;
  if (edits.hasNextPage) return "missing_edit_history";
  if (edits.totalCount !== edits.nodes.length) return null;
  if (!neverEdited && (!edits.nodes.length || accountId(editor) !== author)) return "multiple_or_unknown_editors";
  return edits.nodes.every((edit) => record(edit) && accountId(edit.editor) === author)
    ? true
    : "multiple_or_unknown_editors";
}

function decodeComment(raw: unknown, connectorInstanceId: string): ReviewComment | undefined {
  if (!record(raw)) return;
  const { fullDatabaseId, body, createdAt, lastEditedAt, originalCommit } = raw;
  const authorId = accountId(raw.author);
  const authorAssociation = ASSOCIATIONS.find((known) => known === raw.authorAssociation);
  const commitSha = originalCommit === null ? null : record(originalCommit) ? originalCommit.oid : undefined;
  if (
    typeof fullDatabaseId !== "string" ||
    !/^[1-9]\d*$/.test(fullDatabaseId) ||
    typeof body !== "string" ||
    authorId === undefined ||
    !authorAssociation ||
    !(commitSha === null || sha(commitSha)) ||
    !timestamp(createdAt) ||
    !(lastEditedAt === null || timestamp(lastEditedAt))
  )
    return;
  const sourceObjectId = `github:review_comment:${fullDatabaseId}`;
  const own = authorId === null ? "multiple_or_unknown_editors" : editedOnlyBy(authorId, raw);
  if (own === null) return;
  const authorship: RevisionAuthorship =
    own === true && authorId !== null
      ? {
          status: "proven",
          connectorInstanceId,
          sourceObjectId,
          sourceRevision: lastEditedAt ?? createdAt,
          authorAccountId: authorId,
        }
      : {
          status: "unknown",
          connectorInstanceId,
          sourceObjectId,
          reportedAuthorAccountId: authorId,
          reason: own === true ? "multiple_or_unknown_editors" : own,
        };
  return {
    commentId: fullDatabaseId,
    body,
    authorId,
    authorAssociation,
    commitSha,
    createdAtIso: createdAt,
    authorship,
  };
}

/** Every thread with every comment, or an error. */
export function reviewThreadReader(open: OpenReadSession, connectorInstanceId: string) {
  const read = readWith(open);
  return async function listReviewThreads(
    repo: CodeHostRepo,
    number: number,
  ): Promise<CodeHostResult<readonly ReviewThread[]>> {
    if (!Number.isSafeInteger(number) || number <= 0 || number > 2147483647) return invalid("prNumber");
    return read<readonly ReviewThread[]>(repo, async (session, { owner, name }) => {
      const threads: ReviewThread[] = [];
      const threadIds = new Set<string>();
      const commentIds = new Set<string>();
      let cursor: string | null = null;
      let total: number | undefined;
      for (let page = 0; page < MAX_THREAD_PAGES; page++) {
        const reply = await session.graphql({ query: QUERY, variables: { owner, name, number, cursor } });
        if (!reply.ok) return reply;
        const { status, body } = reply.value;
        // The error texts are upstream text, so none of it is passed on.
        if (status !== 200 || !record(body) || body.errors !== undefined) return malformed();
        const repository = record(body.data) ? body.data.repository : undefined;
        // Unlike REST, this follows a renamed repository without saying so.
        if (!record(repository) || !matchesFullName(repository.nameWithOwner, owner, name)) return malformed();
        const found = record(repository.pullRequest) ? connection(repository.pullRequest.reviewThreads) : undefined;
        if (!found) return malformed();
        total ??= found.totalCount;
        if (found.totalCount !== total) return incomplete();
        for (const raw of found.nodes) {
          if (!record(raw)) return malformed();
          const { id, isResolved, isOutdated, path, line } = raw;
          const list = connection(raw.comments);
          if (
            typeof id !== "string" ||
            !id ||
            threadIds.has(id) ||
            typeof isResolved !== "boolean" ||
            typeof isOutdated !== "boolean" ||
            typeof path !== "string" ||
            !path ||
            !(line === null || (typeof line === "number" && Number.isSafeInteger(line) && line > 0)) ||
            !list
          )
            return malformed();
          // A thread with more comments than one page is rare enough to be refused instead of read further.
          if (list.hasNextPage || list.totalCount !== list.nodes.length) return incomplete();
          const comments: ReviewComment[] = [];
          for (const node of list.nodes) {
            const comment = decodeComment(node, connectorInstanceId);
            if (!comment || commentIds.has(comment.commentId)) return malformed();
            commentIds.add(comment.commentId);
            comments.push(comment);
          }
          threadIds.add(id);
          threads.push({ threadId: id, resolved: isResolved, outdated: isOutdated, path, line, comments });
        }
        if (!found.hasNextPage) return threads.length === total ? ok(threads) : incomplete();
        if (typeof found.endCursor !== "string" || !found.endCursor || found.endCursor === cursor) return incomplete();
        cursor = found.endCursor;
      }
      return incomplete();
    });
  };
}
