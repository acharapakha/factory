import { describe, expect, it } from "bun:test";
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

function fixture(fields: Record<string, unknown> = {}, hostname = "github.com", visibility?: string) {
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
    read: (asked: boolean) => {
      const result = Response.json({ data: { repository: { pullRequest: pr, ...(asked && { visibility }) } } });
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
          expect(operation.query).toMatch(/\bmergeable\b/);
          return replies.read(/\bvisibility\b/.test(operation.query));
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

const removal = { status: "removed", removedAt: removed.createdAt, reason: removed.reason, groupHeadSha: group };

describe("queue", () => {
  // Why: the queue combines the approved head with a moving main and must never jump ahead.
  it("enqueue sends only the pinned head and pull request", async () => {
    const { host, calls, writes } = fixture();
    expect<unknown>(await host.enqueuePr(enqueue)).toStrictEqual({ ok: true, value: receipt });
    expect(calls).toStrictEqual(["https://api.github.com/user", "https://api.github.com/graphql"]);
    if (writes.length !== 1) expect.unreachable();
    expect(writes[0]?.query ?? "").toMatch(/enqueuePullRequest/);
    expect(writes[0]?.variables).toStrictEqual({
      input: { pullRequestId: "pull", expectedHeadOid: headSha, jump: false },
    });
  });

  it("one query binds the current tip, pull request text and queue ID", async () => {
    const { host, calls } = fixture({ baseRef: { target: { oid: headSha } } });
    expect(await host.readQueue(target)).toMatchObject({
      ok: true,
      value: {
        pr: { headSha, baseSha: group, representationDigest: digest(text) },
        baseTip: headSha,
        pullRequestId: "pull",
        enabled: true,
      },
    });
    if (calls.length !== 2) expect.unreachable();
  });

  // Why: a missing answer has to count as private.
  it("only a repository that GitHub calls public is reported as public", async () => {
    for (const visibility of ["PUBLIC", "PRIVATE", "INTERNAL", undefined]) {
      const read = await fixture({}, undefined, visibility).host.readQueue(target);
      if (!read.ok) expect.unreachable();
      expect(read.value.publicVisibility).toBe(visibility === "PUBLIC" ? true : undefined);
    }
  });

  it("only a confirmed conflict on an open pull request rules out merging", async () => {
    for (const mergeable of ["CONFLICTING", "UNKNOWN", "MERGEABLE"]) {
      const read = await fixture({ mergeable }).host.readQueue(target);
      if (!read.ok) expect.unreachable();
      expect(read.value.pr.conflict).toBe(mergeable === "CONFLICTING" ? true : undefined);
    }
  });

  // Why: policy must stop exploratory work before contacting the host.
  it("enqueue respects merge policy and exploratory branches", async () => {
    const { host, calls } = fixture();
    for (const policy of [{ pocRefDetected: true }, { mergePolicy: "forbidden" }] as const)
      expect(await host.enqueuePr({ ...enqueue, ...policy })).toMatchObject({
        error: { kind: "policy_violation" },
      });
    expect(calls).toStrictEqual([]);
  });

  for (const [why, reply, kind] of [
    ["lost", () => Response.error(), "ambiguous"],
    ["partial", () => Response.json({ ...success, errors: [{ message: "Forbidden" }] }), "ambiguous"],
    ["denied", () => Response.json({ data: null, errors: [{ type: "FORBIDDEN" }] }), "permission_denied"],
  ] as const) {
    // Why: only a typed refusal proves rejection, and no uncertain mutation may be repeated.
    it(`enqueue handles a ${why} reply`, async () => {
      const { host, replies, writes } = fixture();
      replies.write = reply;
      expect(await host.enqueuePr(enqueue)).toMatchObject({ error: { kind } });
      if (writes.length !== 1) expect.unreachable();
    });
  }

  // Why: the active entry supersedes the earlier removal, even when its group is mergeable.
  it("a re-added pull request is waiting", async () => {
    const timelineItems = timeline(added, removed, { ...added, createdAt: "2026-01-01T00:02:00Z" });
    const mergeQueueEntry = { ...queued, state: "MERGEABLE", baseCommit: { oid: headSha }, headCommit: { oid: group } };
    const { host, calls } = fixture({ ...waiting, timelineItems, mergeQueueEntry }, "example.org");
    const entry = { ...receipt, state: "mergeable", groupBaseSha: headSha, groupHeadSha: group };
    expect(await host.readQueue(target)).toMatchObject({
      ok: true,
      value: { current: { ...seen, status: "waiting", entry } },
    });
    expect(calls.at(-1)).toBe("https://example.org/api/graphql");
  });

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
    it(`read and dequeue agree on ${result.status}`, async () => {
      const { host, writes } = fixture(fields);
      const expected = { ok: true, value: { ...seen, ...result } };
      expect(await host.readQueue(target)).toMatchObject({ ok: true, value: { current: expected.value } });
      expect<unknown>(await host.dequeuePr(dequeue)).toStrictEqual(expected);
      if (writes.length !== 0) expect.unreachable();
    });
  }

  // Why: GitHub writes a removal for a merge too, seconds before the pull request says so, and sometimes it never does.
  // Taken for a failure, the same change would be queued and merged again.
  it("a merge that the pull request doesn't show yet is neither removed nor closed", async () => {
    const timelineItems = timeline(added, { ...removed, reason: "merged" });
    for (const state of ["OPEN", "CLOSED"]) {
      const { host, writes } = fixture({ state, timelineItems });
      expect(await host.readQueue(target)).toMatchObject({
        error: { kind: "unavailable", retryable: true, reason: "queue_merge_unconfirmed" },
      });
      if ((await host.dequeuePr(dequeue)).ok !== false) expect.unreachable();
      if (writes.length !== 0) expect.unreachable();
    }
    // Somebody queued it again, and that attempt failed.
    const later = (event: object) => ({ ...event, createdAt: "2026-01-01T00:02:00Z" });
    const again = timeline(added, { ...removed, reason: "merged" }, later(added), later(removed));
    if ((await fixture({ timelineItems: again }).host.readQueue(target)).ok !== false) expect.unreachable();
    const merged = fixture({ state: "MERGED", mergeCommit: { oid: group }, timelineItems });
    expect(await merged.host.readQueue(target)).toMatchObject({ value: { current: { status: "merged" } } });
  });

  // Why: GitHub's times have whole seconds, and a conflict can throw a pull request out at once.
  it("a removal in the second of its addition counts by its place", async () => {
    const { host } = fixture({ timelineItems: timeline(added, { ...removed, createdAt: added.createdAt }) });
    expect(await host.readQueue(target)).toMatchObject({ value: { current: { status: "removed" } } });
  });

  // Why: partial or contradictory data proves neither absence nor a merge.
  it("incomplete or contradictory queue reads stay unknown", async () => {
    for (const fields of [
      { isInMergeQueue: true },
      { state: "MERGED" },
      { state: "CLOSED", mergeCommit: { oid: group } },
      { timelineItems: timeline(added, removed, added) },
      { timelineItems: { nodes: [], pageInfo: { hasPreviousPage: true, hasNextPage: false } } },
      { timelineItems: timeline(null) },
      { headRepository: { full_name: "other/widget" } },
      { number: 2 },
      { baseRef: {} },
      { isMergeQueueEnabled: null },
      { mergeable: null },
    ])
      if ((await fixture(fields).host.readQueue(target)).ok !== false) expect.unreachable();
  });

  // Why: a caller waits and looks again after a passing failure. A lasting refusal would keep it waiting forever.
  it("only a passing failure of a look may be tried again", async () => {
    for (const [type, error] of [
      ["FORBIDDEN", { kind: "permission_denied" }],
      ["NOT_FOUND", { kind: "not_found", resource: "pr" }],
      ["RATE_LIMITED", { kind: "unavailable", retryable: true }],
    ] as const) {
      const { host, replies } = fixture();
      replies.read = () => Response.json({ data: null, errors: [{ type }] });
      expect(await host.readQueue(target)).toMatchObject({ error });
    }
  });

  // Why: GitHub's answer may leave the entry out. Then only another look tells.
  it("dequeue looks again if the answer names no entry", async () => {
    const { host, replies, writes } = fixture(waiting);
    replies.write = () => Response.json({ data: { dequeuePullRequest: { mergeQueueEntry: null } } });
    replies.next = { isInMergeQueue: false, mergeQueueEntry: null, timelineItems: timeline(added, removed) };
    expect<unknown>(await host.dequeuePr(dequeue)).toStrictEqual({ ok: true, value: { ...seen, ...removal } });
    if (writes.length !== 1) expect.unreachable();
  });

  // Why: GitHub accepts only the PR ID, so a replacement entry must be caught before sending.
  it("dequeue leaves another entry alone and reads back a matching removal", async () => {
    const { host, replies, writes } = fixture(waiting);
    if ((await host.dequeuePr({ ...target, entryId: "old" })).ok !== false) expect.unreachable();
    if (writes.length !== 0) expect.unreachable();
    replies.write = dequeued;
    replies.next = { isInMergeQueue: false, mergeQueueEntry: null, timelineItems: timeline(added, removed) };
    expect<unknown>(await host.dequeuePr(dequeue)).toStrictEqual({
      ok: true,
      value: { ...seen, ...removal },
    });
    expect<unknown>(writes.length).toBe(1);
    expect(writes[0]?.query ?? "").toMatch(/dequeuePullRequest/);
    expect(writes[0]?.variables).toStrictEqual({ input: { id: "pull" } });
  });

  // Why: a successful mutation payload and the same live entry disagree about the outcome.
  it("dequeue stays ambiguous if the entry is still there", async () => {
    const { host, replies, writes } = fixture(waiting);
    replies.write = dequeued;
    expect(await host.dequeuePr(dequeue)).toMatchObject({
      error: { kind: "ambiguous" },
    });
    if (writes.length !== 1) expect.unreachable();
  });
});
