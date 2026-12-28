import {
  type CodeHostResult,
  MERGE_QUEUE_DISABLED,
  type MergeQueue,
  PR_CHANGED,
  PR_NOT_OPEN,
  QUEUE_MERGE_UNCONFIRMED,
  type QueueEntry,
  type QueueStatus,
  type ReadQueueRequest,
} from "@acharapakha/factory-ports/code-host";
import { isNonNegativeInt, isPositiveInt, type OpenReadSession, type ReadSession } from "./facts.ts";
import { fail, invalid, ok, record, unavailable } from "./http.ts";
import { assessMerge } from "./merge.ts";
import { branch, readWith, sha, timestamp, validTarget } from "./pr-read.ts";
import { validDigest } from "./probes.ts";
import { validPolicy } from "./pulls.ts";
import { ambiguous, type OpenWriter, precondition, unreadable, violation, type Writer, writeWith } from "./write.ts";

const fields = "id state position enqueuedAt baseCommit { oid } headCommit { oid }";
const query = `query Queue($owner: String!, $name: String!, $number: Int!, $follow: Boolean!,
  $last: Int!, $types: [PullRequestTimelineItemsItemType!]!) {
  repository(owner: $owner, name: $name, followRenames: $follow) {
    pullRequest(number: $number) {
      id state headRefOid baseRefName mergeCommit { oid } isInMergeQueue isMergeQueueEnabled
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
  const pr = body.data.repository.pullRequest;
  if (!record(pr) || !id(pr.id) || typeof pr.isMergeQueueEnabled !== "boolean") return incomplete();
  const current = status(pr, s.now());
  if (current === QUEUE_MERGE_UNCONFIRMED) return unavailable(current);
  return current ? ok({ current, pullRequestId: pr.id, enabled: pr.isMergeQueueEnabled }) : incomplete();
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
      const { expectedHeadSha, expectedBaseRef, requiredChecksOnHead: checks } = input;
      if (
        !validTarget(input.repo) ||
        !isPositiveInt(input.prNumber) ||
        !sha(expectedHeadSha) ||
        !branch(expectedBaseRef) ||
        !validDigest(input.expectedPrRepresentationDigest) ||
        !validPolicy(input) ||
        !Array.isArray(checks) ||
        !Array.from(checks).every((v) => typeof v === "string" && v.trim())
      )
        return invalid("enqueue");
      if (input.mergePolicy === "forbidden" || input.pocRefDetected) return violation("poc_merge_forbidden");
      const req = { ...input, repo: { ...input.repo }, requiredChecksOnHead: [...checks] };
      const assess = assessMerge(req);
      return write(req.repo, "enqueue_pr", async (s, send) => {
        let pullRequestId: string | undefined;
        // Check membership before assessing the PR and again immediately before dispatch.
        for (;;) {
          const before = await look(s, req);
          if (!before.ok) {
            const landed = "reason" in before.error && before.error.reason === QUEUE_MERGE_UNCONFIRMED;
            return landed ? precondition(QUEUE_MERGE_UNCONFIRMED) : unreadable();
          }
          const { current, enabled } = before.value;
          if (current.headSha !== expectedHeadSha || current.baseRef !== expectedBaseRef)
            return precondition(PR_CHANGED);
          if (current.status === "waiting") return ok(current.entry);
          if (current.status === "merged" || current.status === "closed") return precondition(PR_NOT_OPEN);
          if (!enabled) return precondition(MERGE_QUEUE_DISABLED);
          if (pullRequestId !== undefined) {
            if (pullRequestId !== before.value.pullRequestId) return precondition(PR_CHANGED);
            break;
          }
          pullRequestId = before.value.pullRequestId;
          const checked = await assess(s);
          if (!checked.ok) return checked;
        }
        const result = await mutate(send, { pullRequestId, expectedHeadOid: expectedHeadSha, jump: false });
        if (!result.ok) return result;
        const created = entry(result.value, expectedHeadSha);
        return created ? ok(created) : ambiguous("enqueue_pr");
      });
    },
    async readQueue({ repo, prNumber }) {
      if (!isPositiveInt(prNumber)) return invalid("prNumber");
      return read(repo, async (s, repo) => {
        const result = await look(s, { repo, prNumber });
        return result.ok ? ok(result.value.current) : result;
      });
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
