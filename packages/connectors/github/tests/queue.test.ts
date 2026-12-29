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
  ...target,
  expectedHeadSha: headSha,
  expectedBaseRef: "main",
  expectedPrRepresentationDigest: digest(text),
  requiredChecksOnHead: ["build"],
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
    last: {},
    check: "success",
    required: [] as string[],
  };
  const writes: { query: string; variables: unknown }[] = [];
  const calls: string[] = [];

  const pull = { ...text, number: 1, state: "open", merged: false, draft: false };
  const host = githubCodeHost({
    gh: { hostname, account: "owner", allowedRepos: [repo], exec: async () => "synthetic-login\n" },
    now: () => seen.observedAtMs,
    transport: async (r) => {
      const path = new URL(r.url).pathname.replace(/^\/api\/v3/, "").replace(/^\/repos\/octo\/widget/, "");
      calls.push(r.url);
      if (r.method === "POST") {
        const operation: { query: string; variables: unknown } = await r.json();
        if (!operation.query.includes("mutation")) return replies.read();
        writes.push(operation);
        return replies.write();
      }
      if (path === "/user") return Response.json({ login: "owner" });
      if (!path) return Response.json(repository);
      if (path === "/pulls/1")
        return Response.json({
          ...pull,
          head: { ref: "topic", sha: headSha, repo: repository },
          base: { ref: "main", sha: group, repo: repository },
          ...replies.last,
        });
      if (path === "/git/ref/heads/topic")
        return Response.json({
          ref: "refs/heads/topic",
          url: r.url.replace("/ref/", "/refs/"),
          object: { type: "commit", sha: headSha },
        });
      if (path.endsWith("/check-runs")) return Response.json({ total_count: 0, check_runs: [] });
      if (path.endsWith("/check-suites")) return Response.json({ total_count: 0, check_suites: [] });
      if (path.endsWith("/status")) {
        const statuses = [{ context: "build", state: replies.check }];
        return Response.json({ repository, sha: headSha, total_count: 1, statuses });
      }
      if (path === "/rules/branches/main") return Response.json([]);
      if (path === "/branches/main")
        return Response.json({ name: "main", protection: { required_status_checks: { contexts: replies.required } } });
      return Response.json({}, { status: 404 });
    },
  });
  return { host, calls, writes, replies };
}

// Why: the queue combines the approved head with a moving main and must never jump ahead.
test("enqueue checks the pull request once and sends only the pinned head and pull request", async () => {
  const { host, calls, writes } = fixture();
  assert.deepEqual(await host.enqueuePr(enqueue), { ok: true, value: receipt });
  assert.equal(calls.filter((url) => url.endsWith("/pulls/1")).length, 1);
  assert.equal(calls.filter((url) => url.includes("/status?")).length, 1);
  assert.equal(calls.at(-1), "https://api.github.com/graphql");
  assert.equal(writes.length, 1);
  assert.match(writes[0]?.query ?? "", /enqueuePullRequest/);
  assert.deepEqual(writes[0]?.variables, { input: { pullRequestId: "pull", expectedHeadOid: headSha, jump: false } });
});

for (const [why, last] of Object.entries({
  head: { head: { ref: "topic", sha: group, repo: { full_name: "octo/widget" } } },
  text: { body: "Edited" },
  draft: { draft: true },
})) {
  // Why: even a change on the final read voids the approval.
  test(`enqueue stops on a late change to ${why}`, async () => {
    const { host, replies, writes } = fixture();
    replies.last = last;
    assert.equal((await host.enqueuePr(enqueue)).ok, false);
    assert.equal(writes.length, 0);
  });
}

test("enqueue waits for a missing branch check before sending the mutation", async () => {
  const { host, replies, writes } = fixture();
  replies.required.push("slow");
  assert.partialDeepStrictEqual(await host.enqueuePr(enqueue), {
    error: { reason: "ci_not_green_on_head", checks: { overall: "pending", awaited: "ci_check_missing:slow" } },
  });
  assert.equal(writes.length, 0);
});

// A red check at dispatch must stop the enqueue.
test("enqueue refuses a red check", async () => {
  const { host, replies, writes } = fixture();
  replies.check = "failure";
  assert.partialDeepStrictEqual(await host.enqueuePr(enqueue), { error: { reason: "ci_not_green_on_head" } });
  assert.equal(writes.length, 0);
});

// Why: a disabled queue is distinct from an unreadable one and never allows direct merge.
test("enqueue refuses a missing queue before dispatch", async () => {
  const { host, writes } = fixture({ isMergeQueueEnabled: false });
  assert.partialDeepStrictEqual(await host.enqueuePr(enqueue), {
    error: { reason: "merge_queue_disabled", notSent: true },
  });
  assert.equal(writes.length, 0);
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

// Why: a repeated request can find the first entry while the group is still being built.
test("enqueue returns the existing entry for the approved head only", async () => {
  const { host, writes } = fixture(waiting);
  assert.deepEqual(await host.enqueuePr(enqueue), { ok: true, value: receipt });
  assert.equal((await host.enqueuePr({ ...enqueue, expectedHeadSha: group })).ok, false);
  assert.equal(writes.length, 0);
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
  assert.deepEqual(await host.readQueue(target), { ok: true, value: { ...seen, status: "waiting", entry } });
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
    assert.deepEqual(await host.readQueue(target), expected);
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
    assert.partialDeepStrictEqual(await host.enqueuePr(enqueue), {
      error: { reason: "queue_merge_unconfirmed", notSent: true },
    });
    assert.equal((await host.dequeuePr(dequeue)).ok, false);
    assert.equal(writes.length, 0);
  }
  // Somebody queued it again, and that attempt failed.
  const later = (event: object) => ({ ...event, createdAt: "2026-01-01T00:02:00Z" });
  const again = timeline(added, { ...removed, reason: "merged" }, later(added), later(removed));
  assert.equal((await fixture({ timelineItems: again }).host.readQueue(target)).ok, false);
  const merged = fixture({ state: "MERGED", mergeCommit: { oid: group }, timelineItems });
  assert.partialDeepStrictEqual(await merged.host.readQueue(target), { value: { status: "merged" } });
});

// Why: GitHub's times have whole seconds, and a conflict can throw a pull request out at once.
test("a removal in the second of its addition counts by its place", async () => {
  const { host } = fixture({ timelineItems: timeline(added, { ...removed, createdAt: added.createdAt }) });
  assert.partialDeepStrictEqual(await host.readQueue(target), { value: { status: "removed" } });
});

// Why: neither partial data nor an old removal proves absence.
test("incomplete or contradictory queue reads stay unknown", async () => {
  for (const fields of [
    { isInMergeQueue: true },
    { state: "MERGED" },
    { timelineItems: timeline(added, removed, added) },
    { timelineItems: { nodes: [], pageInfo: { hasPreviousPage: true, hasNextPage: false } } },
    { timelineItems: timeline(null) },
    { isMergeQueueEnabled: null },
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

// Why: somebody else can enqueue while the checks are being read.
test("enqueue checks for a new entry again just before dispatch", async () => {
  const { host, replies, writes } = fixture();
  replies.next = waiting;
  assert.deepEqual(await host.enqueuePr(enqueue), { ok: true, value: receipt });
  assert.equal(writes.length, 0);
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
