import assert from "node:assert/strict";
import { test } from "node:test";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import { digest } from "@acharapakha/factory-contracts/digest";

const repo = { owner: "octo", name: "widget" };
const target = { repo, prNumber: 1 };
const headSha = "a".repeat(40);
const group = "b".repeat(40);
const text = { head: "topic", base: "main", title: "Ship", body: "Ready" };
const enqueue = {
  repo,
  headRef: "topic",
  expectedHeadSha: headSha,
  pullRequestId: "pull",
};
const instant = "2026-01-01T00:00:00Z";
const seen = { headSha, baseRef: "main", observedAtMs: Date.parse(instant) };
const entry = { id: "entry", position: 1, enqueuedAt: instant };
const dequeue = { ...target, entryId: entry.id };
const queued = { ...entry, state: "QUEUED", baseCommit: null, headCommit: null };
const waiting = { isInMergeQueue: true, mergeQueueEntry: queued };
const receipt = { ...entry, headSha, state: "queued", groupBaseSha: null, groupHeadSha: null };
const added = { __typename: "AddedToMergeQueueEvent", createdAt: instant };
const removed = {
  __typename: "RemovedFromMergeQueueEvent",
  createdAt: "2026-01-01T00:01:00Z",
  beforeCommit: { oid: group },
  reason: "failed_checks",
};
const timeline = (...nodes: unknown[]) => ({ nodes, pageInfo: { hasPreviousPage: false, hasNextPage: false } });
const dequeued = () => Response.json({ data: { dequeuePullRequest: { mergeQueueEntry: { id: entry.id } } } });
const success = { data: { enqueuePullRequest: { mergeQueueEntry: queued } } };

function fixture(fields: Record<string, unknown> = {}, hostname = "github.com") {
  const repository = {
    full_name: "octo/widget",
    owner: { login: "octo", type: "User" },
    visibility: "private",
    default_branch: "main",
    permissions: { pull: true, push: true },
  };
  const pr = {
    id: "pull",
    state: "OPEN",
    number: 1,
    title: text.title,
    body: text.body,
    isDraft: false,
    mergeable: "UNKNOWN",
    headRefName: text.head,
    baseRefOid: group,
    headRepository: repository,
    baseRepository: repository,
    baseRef: { target: { oid: group } },
    headRefOid: headSha,
    baseRefName: "main",
    mergeCommit: null,
    isMergeQueueEnabled: true,
    isInMergeQueue: false,
    mergeQueueEntry: null,
    timelineItems: timeline(),
    ...fields,
  };
  const replies = {
    next: fields,
    read: () => {
      const result = Response.json({ data: { repository: { pullRequest: pr } } });
      Object.assign(pr, replies.next);
      return result;
    },
    write: () => Response.json(success),
  };
  const writes: { query: string; variables: unknown }[] = [];
  const calls: string[] = [];

  const host = githubCodeHost({
    gh: { hostname, account: "owner", allowedRepos: [repo], exec: async () => "synthetic-login\n" },
    now: () => seen.observedAtMs,
    transport: async (r) => {
      const path = new URL(r.url).pathname.replace(/^\/api\/v3/, "").replace(/^\/repos\/octo\/widget/, "");
      calls.push(r.url);
      if (r.method === "POST") {
        const operation: { query: string; variables: unknown } = await r.json();
        if (!operation.query.includes("mutation")) {
          assert.match(operation.query, /\bmergeable\b/);
          return replies.read();
        }
        writes.push(operation);
        return replies.write();
      }
      if (path === "/user") return Response.json({ login: "owner" });
      return Response.json({}, { status: 404 });
    },
  });
  return { host, calls, writes, replies };
}

// Why: the queue combines the approved head with a moving main and must never jump ahead.
test("enqueue sends only the pinned head and pull request", async () => {
  const { host, calls, writes } = fixture();
  assert.deepEqual(await host.enqueuePr(enqueue), { ok: true, value: receipt });
  assert.deepEqual(calls, ["https://api.github.com/user", "https://api.github.com/graphql"]);
  assert.equal(writes.length, 1);
  assert.match(writes[0]?.query ?? "", /enqueuePullRequest/);
  assert.deepEqual(writes[0]?.variables, { input: { pullRequestId: "pull", expectedHeadOid: headSha, jump: false } });
});

test("one query binds the current tip, pull request text and queue ID", async () => {
  const { host, calls } = fixture({ baseRef: { target: { oid: headSha } } });
  assert.partialDeepStrictEqual(await host.readQueue(target), {
    ok: true,
    value: {
      pr: { headSha, baseSha: group, representationDigest: digest(text) },
      baseTip: headSha,
      pullRequestId: "pull",
      enabled: true,
    },
  });
  assert.equal(calls.length, 2);
});

test("only a confirmed conflict on an open pull request rules out merging", async () => {
  for (const mergeable of ["CONFLICTING", "UNKNOWN", "MERGEABLE"]) {
    const read = await fixture({ mergeable }).host.readQueue(target);
    assert.ok(read.ok);
    assert.equal(read.value.pr.conflict, mergeable === "CONFLICTING" ? true : undefined);
  }
});
// Why: policy must stop exploratory work before contacting the host.
test("enqueue respects merge policy and exploratory branches", async () => {
  const { host, calls } = fixture();
  for (const policy of [{ pocRefDetected: true }, { mergePolicy: "forbidden" }] as const)
    assert.partialDeepStrictEqual(await host.enqueuePr({ ...enqueue, ...policy }), {
      error: { kind: "policy_violation" },
    });
  assert.deepEqual(calls, []);
});

for (const [why, reply, kind] of [
  ["lost", () => Response.error(), "ambiguous"],
  ["partial", () => Response.json({ ...success, errors: [{ message: "Forbidden" }] }), "ambiguous"],
  ["denied", () => Response.json({ data: null, errors: [{ type: "FORBIDDEN" }] }), "permission_denied"],
] as const) {
  // Why: only a typed refusal proves rejection, and no uncertain mutation may be repeated.
  test(`enqueue handles a ${why} reply`, async () => {
    const { host, replies, writes } = fixture();
    replies.write = reply;
    assert.partialDeepStrictEqual(await host.enqueuePr(enqueue), { error: { kind } });
    assert.equal(writes.length, 1);
  });
}

// Why: the active entry supersedes the earlier removal, even when its group is mergeable.
test("a re-added pull request is waiting", async () => {
  const timelineItems = timeline(added, removed, { ...added, createdAt: "2026-01-01T00:02:00Z" });
  const mergeQueueEntry = { ...queued, state: "MERGEABLE", baseCommit: { oid: headSha }, headCommit: { oid: group } };
  const { host, calls } = fixture({ ...waiting, timelineItems, mergeQueueEntry }, "example.org");
  const entry = { ...receipt, state: "mergeable", groupBaseSha: headSha, groupHeadSha: group };
  assert.partialDeepStrictEqual(await host.readQueue(target), {
    ok: true,
    value: { current: { ...seen, status: "waiting", entry } },
  });
  assert.equal(calls.at(-1), "https://example.org/api/graphql");
});

const removal = { status: "removed", removedAt: removed.createdAt, reason: removed.reason, groupHeadSha: group };
for (const [fields, result] of [
  [{}, { status: "not_queued" }],
  [{ state: "CLOSED" }, { status: "closed" }],
  [
    { state: "MERGED", mergeCommit: { oid: group } },
    { status: "merged", mergeCommitSha: group },
  ],
  [{ timelineItems: timeline(added, removed) }, removal],
] as const) {
  // Why: once out of the queue, a repeated dequeue must only report the current observation.
  test(`read and dequeue agree on ${result.status}`, async () => {
    const { host, writes } = fixture(fields);
    const expected = { ok: true, value: { ...seen, ...result } };
    assert.partialDeepStrictEqual(await host.readQueue(target), { ok: true, value: { current: expected.value } });
    assert.deepEqual(await host.dequeuePr(dequeue), expected);
    assert.equal(writes.length, 0);
  });
}

// Why: GitHub writes a removal for a merge too, seconds before the pull request says so, and sometimes it never does.
// Taken for a failure, the same change would be queued and merged again.
test("a merge that the pull request doesn't show yet is neither removed nor closed", async () => {
  const timelineItems = timeline(added, { ...removed, reason: "merged" });
  for (const state of ["OPEN", "CLOSED"]) {
    const { host, writes } = fixture({ state, timelineItems });
    assert.partialDeepStrictEqual(await host.readQueue(target), {
      error: { kind: "unavailable", retryable: true, reason: "queue_merge_unconfirmed" },
    });
    assert.equal((await host.dequeuePr(dequeue)).ok, false);
    assert.equal(writes.length, 0);
  }
  // Somebody queued it again, and that attempt failed.
  const later = (event: object) => ({ ...event, createdAt: "2026-01-01T00:02:00Z" });
  const again = timeline(added, { ...removed, reason: "merged" }, later(added), later(removed));
  assert.equal((await fixture({ timelineItems: again }).host.readQueue(target)).ok, false);
  const merged = fixture({ state: "MERGED", mergeCommit: { oid: group }, timelineItems });
  assert.partialDeepStrictEqual(await merged.host.readQueue(target), { value: { current: { status: "merged" } } });
});

// Why: GitHub's times have whole seconds, and a conflict can throw a pull request out at once.
test("a removal in the second of its addition counts by its place", async () => {
  const { host } = fixture({ timelineItems: timeline(added, { ...removed, createdAt: added.createdAt }) });
  assert.partialDeepStrictEqual(await host.readQueue(target), { value: { current: { status: "removed" } } });
});

// Why: neither partial data nor an old removal proves absence.
test("incomplete or contradictory queue reads stay unknown", async () => {
  for (const fields of [
    { isInMergeQueue: true },
    { state: "MERGED" },
    { timelineItems: timeline(added, removed, added) },
    { timelineItems: { nodes: [], pageInfo: { hasPreviousPage: true, hasNextPage: false } } },
    { timelineItems: timeline(null) },
    { headRepository: { full_name: "other/widget" } },
    { number: 2 },
    { baseRef: {} },
    { isMergeQueueEnabled: null },
    { mergeable: null },
  ])
    assert.equal((await fixture(fields).host.readQueue(target)).ok, false);
});

// Why: a caller waits and looks again after a passing failure. A lasting refusal would keep it waiting forever.
test("only a passing failure of a look may be tried again", async () => {
  for (const [type, error] of [
    ["FORBIDDEN", { kind: "permission_denied" }],
    ["NOT_FOUND", { kind: "not_found", resource: "pr" }],
    ["RATE_LIMITED", { kind: "unavailable", retryable: true }],
  ] as const) {
    const { host, replies } = fixture();
    replies.read = () => Response.json({ data: null, errors: [{ type }] });
    assert.partialDeepStrictEqual(await host.readQueue(target), { error });
  }
});

// Why: GitHub's answer may leave the entry out. Then only another look tells.
test("dequeue looks again if the answer names no entry", async () => {
  const { host, replies, writes } = fixture(waiting);
  replies.write = () => Response.json({ data: { dequeuePullRequest: { mergeQueueEntry: null } } });
  replies.next = { isInMergeQueue: false, mergeQueueEntry: null, timelineItems: timeline(added, removed) };
  assert.deepEqual(await host.dequeuePr(dequeue), { ok: true, value: { ...seen, ...removal } });
  assert.equal(writes.length, 1);
});

// Why: GitHub accepts only the PR ID, so a replacement entry must be caught before sending.
test("dequeue leaves another entry alone and reads back a matching removal", async () => {
  const { host, replies, writes } = fixture(waiting);
  assert.equal((await host.dequeuePr({ ...target, entryId: "old" })).ok, false);
  assert.equal(writes.length, 0);
  replies.write = dequeued;
  replies.next = { isInMergeQueue: false, mergeQueueEntry: null, timelineItems: timeline(added, removed) };
  assert.deepEqual(await host.dequeuePr(dequeue), {
    ok: true,
    value: { ...seen, ...removal },
  });
  assert.equal(writes.length, 1);
  assert.match(writes[0]?.query ?? "", /dequeuePullRequest/);
  assert.deepEqual(writes[0]?.variables, { input: { id: "pull" } });
});

// Why: a successful mutation payload and the same live entry disagree about the outcome.
test("dequeue stays ambiguous if the entry is still there", async () => {
  const { host, replies, writes } = fixture(waiting);
  replies.write = dequeued;
  assert.partialDeepStrictEqual(await host.dequeuePr(dequeue), {
    error: { kind: "ambiguous" },
  });
  assert.equal(writes.length, 1);
});
