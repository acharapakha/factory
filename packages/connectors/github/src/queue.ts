import {
  type CodeHostResult,
  type MergeQueue,
  QUEUE_MERGE_UNCONFIRMED,
  type QueueEntry,
  type QueueStatus,
  type ReadQueueRequest,
} from "@acharapakha/factory-ports/code-host";
import { isNonNegativeInt, isPositiveInt, type OpenReadSession, parsePr, type ReadSession } from "./facts.ts";
import { fail, invalid, ok, record, unavailable } from "./http.ts";
import { branch, readWith, sha, timestamp, validTarget } from "./pr-read.ts";
import { validPolicy } from "./pulls.ts";
import { ambiguous, type OpenWriter, precondition, unreadable, violation, type Writer, writeWith } from "./write.ts";

const fields = "id state position enqueuedAt baseCommit { oid } headCommit { oid }";
const query = `query Queue($owner: String!, $name: String!, $number: Int!, $follow: Boolean!,
  $last: Int!, $types: [PullRequestTimelineItemsItemType!]!) {
  repository(owner: $owner, name: $name, followRenames: $follow) {
    visibility
    pullRequest(number: $number) {
      id number state title body isDraft mergeable headRefName headRefOid baseRefName baseRefOid
      headRepository { full_name: nameWithOwner } baseRepository { full_name: nameWithOwner }
      baseRef { target { oid } }
      mergeCommit { oid } isInMergeQueue isMergeQueueEnabled
      mergeQueueEntry { ${fields} }
      timelineItems(last: $last, itemTypes: $types) {
        pageInfo { hasPreviousPage hasNextPage }
        nodes {
          __typename
          ... on AddedToMergeQueueEvent { createdAt }
          ... on RemovedFromMergeQueueEvent { createdAt reason beforeCommit { oid } }
        }
      }
    }
  }
}`;
const enqueue = `mutation Enqueue($input: EnqueuePullRequestInput!) {
  enqueuePullRequest(input: $input) { mergeQueueEntry { ${fields} } }
}`;
const dequeue = `mutation Dequeue($input: DequeuePullRequestInput!) {
  dequeuePullRequest(input: $input) { mergeQueueEntry { id } }
}`;

const id = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const oid = (v: unknown) => (v === null ? null : record(v) && sha(v.oid) ? v.oid : undefined);
const states = ["queued", "awaiting_checks", "mergeable", "unmergeable", "locked"] as const;

function entry(raw: unknown, headSha: string): QueueEntry | undefined {
  if (!record(raw)) return;
  const { id: key, position, enqueuedAt } = raw;
  const state = states.find((name) => name.toUpperCase() === raw.state);
  const groupBaseSha = oid(raw.baseCommit),
    groupHeadSha = oid(raw.headCommit);
  if (
    !id(key) ||
    !state ||
    !isNonNegativeInt(position) ||
    !timestamp(enqueuedAt) ||
    groupBaseSha === undefined ||
    groupHeadSha === undefined
  )
    return;
  return { id: key, state, position, enqueuedAt, headSha, groupBaseSha, groupHeadSha };
}

function status(
  pr: Record<string, unknown>,
  observedAtMs: number,
): QueueStatus | typeof QUEUE_MERGE_UNCONFIRMED | undefined {
  const { headRefOid: headSha, baseRefName: baseRef, state, isInMergeQueue, mergeQueueEntry, timelineItems } = pr;
  const mergeCommitSha = oid(pr.mergeCommit);
  if (
    !sha(headSha) ||
    !branch(baseRef) ||
    typeof isInMergeQueue !== "boolean" ||
    mergeCommitSha === undefined ||
    !record(timelineItems) ||
    !Array.isArray(timelineItems.nodes) ||
    !record(timelineItems.pageInfo)
  )
    return;
  const seen = { headSha, baseRef, observedAtMs };
  const { nodes, pageInfo } = timelineItems;
  if (pageInfo.hasNextPage !== false || typeof pageInfo.hasPreviousPage !== "boolean") return;
  let added: string | undefined;
  let landed = false;
  let removal: Extract<QueueStatus, { status: "removed" }> | undefined;
  for (const event of nodes) {
    if (!record(event) || !timestamp(event.createdAt)) return;
    if (event.__typename === "AddedToMergeQueueEvent") {
      if (added && event.createdAt < added) return;
      added = event.createdAt;
      removal = undefined;
    } else if (event.__typename === "RemovedFromMergeQueueEvent") {
      const { reason, createdAt: removedAt } = event;
      const groupHeadSha = oid(event.beforeCommit);
      if ((reason !== null && typeof reason !== "string") || groupHeadSha === undefined) return;
      if (removal && removedAt <= removal.removedAt) return;
      landed ||= reason === "merged";
      removal = { ...seen, status: "removed", reason, removedAt, groupHeadSha };
    } else return;
  }
  if (isInMergeQueue) {
    const current = entry(mergeQueueEntry, headSha);
    if (state === "OPEN" && current && pr.isMergeQueueEnabled) return { ...seen, status: "waiting", entry: current };
    return;
  }
  if (mergeQueueEntry !== null) return;
  if (state === "MERGED" && mergeCommitSha) return { ...seen, status: "merged", mergeCommitSha };
  if (mergeCommitSha !== null) return;
  // GitHub writes this removal before it marks the pull request as merged, and in rare cases it never marks it.
  if (landed) return QUEUE_MERGE_UNCONFIRMED;
  if (state === "CLOSED") return { ...seen, status: "closed" };
  if (state !== "OPEN") return;
  // Only the newest page matters if it contains both sides of the last attempt.
  if (!nodes.length && !pageInfo.hasPreviousPage) return { ...seen, status: "not_queued" };
  // The times have whole seconds, so within one the order of the events counts.
  if (removal && added && removal.removedAt >= added) return removal;
}

// GitHub answers a used-up limit or a failed part with 200, so another look can succeed.
const incomplete = () => unavailable("Incomplete GitHub queue answer");

async function look(s: ReadSession, { repo, prNumber }: ReadQueueRequest) {
  const variables = {
    owner: repo.owner,
    name: repo.name,
    number: prNumber,
    follow: false,
    last: 100,
    types: ["ADDED_TO_MERGE_QUEUE_EVENT", "REMOVED_FROM_MERGE_QUEUE_EVENT"],
  };
  const response = await s.graphql({ query, variables });
  if (!response.ok) return response;
  const { body, status: code } = response.value;
  if (record(body) && Array.isArray(body.errors)) {
    const errors: unknown[] = body.errors;
    const refused = (type: string) => errors.some((error) => record(error) && error.type === type);
    if (refused("FORBIDDEN")) return fail({ kind: "permission_denied", reason: "GitHub refused queue access" });
    if (refused("NOT_FOUND")) return fail({ kind: "not_found", resource: "pr", ref: String(prNumber) });
  }
  if (code !== 200 || !record(body) || "errors" in body || !record(body.data) || !record(body.data.repository))
    return incomplete();
  const { pullRequest: pr, visibility } = body.data.repository;
  if (!record(pr) || !id(pr.id) || typeof pr.isMergeQueueEnabled !== "boolean") return incomplete();
  const current = status(pr, s.now());
  if (current === QUEUE_MERGE_UNCONFIRMED) return unavailable(current);
  const baseTip = pr.baseRef === null ? null : record(pr.baseRef) ? oid(pr.baseRef.target) : undefined;
  const pull = parsePr(s, repo, prNumber, {
    number: pr.number,
    title: pr.title,
    body: pr.body,
    draft: pr.isDraft,
    state: pr.state === "OPEN" ? "open" : "closed",
    merged: pr.state === "MERGED",
    head: { ref: pr.headRefName, sha: pr.headRefOid, repo: pr.headRepository },
    base: { ref: pr.baseRefName, sha: pr.baseRefOid, repo: pr.baseRepository },
  });
  if (!current || pull.status !== "known" || baseTip === undefined || (baseTip === null && pr.baseRef !== null))
    return incomplete();
  if (pr.mergeable !== "MERGEABLE" && pr.mergeable !== "CONFLICTING" && pr.mergeable !== "UNKNOWN") return incomplete();
  const conflict = pr.state === "OPEN" && pr.mergeable === "CONFLICTING";
  return ok({
    current,
    pr: conflict ? { ...pull.pr, conflict: true as const } : pull.pr,
    baseTip,
    pullRequestId: pr.id,
    enabled: pr.isMergeQueueEnabled,
    ...(visibility === "PUBLIC" && { publicVisibility: true as const }),
  });
}

type Mutation = { id: string } | { pullRequestId: string; expectedHeadOid: string; jump: false };

async function mutate(send: Writer, input: Mutation): Promise<CodeHostResult<unknown>> {
  const adding = "pullRequestId" in input;
  const reply = await send("POST", "/graphql", { query: adding ? enqueue : dequeue, variables: { input } });
  if (!reply.ok) return reply;
  const { status, body } = reply.value;
  const unknown = ambiguous(adding ? "enqueue_pr" : "dequeue_pr");
  if (status !== 200 || !record(body)) return unknown;
  const field = adding ? "enqueuePullRequest" : "dequeuePullRequest";
  const payload = record(body.data) ? body.data[field] : undefined;
  if ("errors" in body) {
    // An error resolving a child of the mutation can follow a successful write.
    if (payload != null || !Array.isArray(body.errors) || body.errors.length !== 1) return unknown;
    const error: unknown = body.errors[0];
    if (
      !record(error) ||
      (error.path !== undefined && !(Array.isArray(error.path) && error.path.length === 1 && error.path[0] === field))
    )
      return unknown;
    if (error.type === "FORBIDDEN") return fail({ kind: "permission_denied", reason: "GitHub refused queue access" });
    if (error.type === "NOT_FOUND" || error.type === "UNPROCESSABLE") return precondition("github_refused_write");
    return unknown;
  }
  return record(payload) ? ok(payload.mergeQueueEntry) : unknown;
}

export function queueOperations(open: OpenReadSession, writer: OpenWriter, now: () => number): MergeQueue {
  const read = readWith(open),
    write = writeWith(writer, now);
  return {
    async enqueuePr(input) {
      const { expectedHeadSha, headRef, pullRequestId } = input;
      if (
        !validTarget(input.repo) ||
        !id(pullRequestId) ||
        !sha(expectedHeadSha) ||
        !branch(headRef) ||
        !validPolicy(input)
      )
        return invalid("enqueue");
      if (headRef.startsWith("poc/") || input.mergePolicy === "forbidden" || input.pocRefDetected)
        return violation("poc_merge_forbidden");
      return write({ ...input.repo }, "enqueue_pr", async (_, send) => {
        const result = await mutate(send, { pullRequestId, expectedHeadOid: expectedHeadSha, jump: false });
        if (!result.ok) return result;
        const created = entry(result.value, expectedHeadSha);
        return created ? ok(created) : ambiguous("enqueue_pr");
      });
    },
    async readQueue({ repo, prNumber }) {
      if (!isPositiveInt(prNumber)) return invalid("prNumber");
      return read(repo, (s, repo) => look(s, { repo, prNumber }));
    },
    async dequeuePr({ repo, prNumber, entryId }) {
      if (!validTarget(repo) || !isPositiveInt(prNumber) || !id(entryId)) return invalid("dequeue");
      const req = { repo: { ...repo }, prNumber };
      return write<QueueStatus>(req.repo, "dequeue_pr", async (s, send) => {
        const before = await look(s, req);
        if (!before.ok) return unreadable();
        const { current, pullRequestId } = before.value;
        if (current.status !== "waiting") return ok(current);
        if (current.entry.id !== entryId) return precondition("queue_entry_changed");
        const result = await mutate(send, { id: pullRequestId });
        if (!result.ok) return result;
        if (result.value !== null && (!record(result.value) || result.value.id !== entryId))
          return ambiguous("dequeue_pr");
        const after = await look(s, req);
        if (!after.ok || after.value.pullRequestId !== pullRequestId || s.invalidated()) return ambiguous("dequeue_pr");
        const observed = after.value.current;
        if (observed.status === "not_queued" || (observed.status === "waiting" && observed.entry.id === entryId))
          return ambiguous("dequeue_pr");
        return ok(observed);
      });
    },
  };
}
