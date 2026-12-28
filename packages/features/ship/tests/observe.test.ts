import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { LivePrState, PrStateFact } from "@acharapakha/factory-ports/code-host";
import { readFailedChecks } from "../src/activities/index.ts";
import { base, head, merged, Store, stage } from "./fixture.ts";

const request = { ...stage, operationKey: "publication" };
const repo = { owner: "org", name: "repo" };
const target = { repo, branch: "topic", baseBranch: "main", prNumber: 7, headSha: head, requiredChecks: ["test"] };
const open = {
  state: "open",
  headSha: head,
  baseRef: "main",
  mergeability: "mergeable",
  reviewDecision: "approved",
} as const;
const rule = { requiredApprovals: 1, requiresCodeOwnerReview: false, requiresUpToDate: true, requiresMergeQueue: true };
const pull = (change: Partial<LivePrState>): PrStateFact => {
  const text = { title: "Title", body: "Body", representationDigest: digest("text") };
  const refs = { headRef: "topic", headSha: head, baseRef: "main", baseSha: base };
  return {
    status: "known",
    pr: { prNumber: 7, state: "open", merged: false, draft: false, ...text, ...refs, ...change },
  };
};
const unreadable = { variant: "unavailable", reason: "host_unreadable" };

function fixture() {
  const store = new Store();
  const { host } = store;
  const checks = { headSha: head, overall: "failed", awaited: "ci_failed:test", entries: [] } as const;
  store.live = { ...store.live, checks_on_head: { status: "known", checks } };
  host.prStatus = async (target, number) => {
    assert.deepEqual([target, number], [repo, 7]);
    return { ok: true, value: open };
  };
  host.mergeRule = async () => ({ ok: true, value: rule });
  const observe = store.run["gate.observePr.v1"];
  return { store, host, observe };
}

// The publication fixes the target, but the checks belong to the head that is there now.
test("an open pull request reports only the facts of the observed head", async () => {
  const { store, observe } = fixture();
  const result = await observe(request);
  assert.equal(result.variant, "observed");
  assert.ok(Number.isFinite(Date.parse(result.observedAt)));
  assert.deepEqual(result, {
    variant: "observed",
    observationId: stage.requestId,
    observedAt: result.observedAt,
    operationId: "operation",
    prNumber: 7,
    publishedRevision: base,
    headRevision: head,
    baseBranch: "main",
    targetBranch: "main",
    status: {
      variant: "open",
      mergeability: "mergeable",
      review: "enough",
      checks: "failed",
      awaited: "ci_failed:test",
      baseRevision: base,
      requiresUpToDate: true,
      route: "queue",
    },
  });
  assert.deepEqual(store.targets, [{ ...target, skipWorkflows: true, effectClass: "merge" }]);
});

// A deleted branch after closure cannot tell us whether the change landed.
for (const state of ["closed", "merged"] as const)
  test(`a ${state} pull request needs only its status`, async () => {
    const { host, observe, store } = fixture();
    host.prStatus = async () => ({ ok: true, value: { ...open, state, mergeCommitSha: merged } });
    host.mergeRule = async () => assert.fail();
    const result = await observe(request);
    assert.equal(result.variant, "observed");
    const expected = state === "closed" ? { variant: state } : { variant: state, mergedRevision: merged };
    assert.deepEqual(result.status, expected);
    assert.deepEqual(store.targets, []);
  });

// Anybody with write access can point a pull request at another branch. A merge there isn't the approved one.
test("a changed target branch is shown beside the approved one", async () => {
  const { host, observe } = fixture();
  host.prStatus = async () => ({
    ok: true,
    value: { ...open, baseRef: "side", state: "merged", mergeCommitSha: merged },
  });
  assert.partialDeepStrictEqual(await observe(request), { baseBranch: "main", targetBranch: "side" });
});

// A retry must give the workflow the same evidence even if the pull request has since closed.
test("the first observation wins on replay and on concurrent attempts", async () => {
  const { host, observe } = fixture();
  let reads = 0;
  host.prStatus = async () => ({
    ok: true,
    value: ++reads === 1 ? open : { state: "closed", headSha: head, baseRef: "main" },
  });
  const [first, second] = await Promise.all([observe(request), observe(request)]);
  assert.equal(first.variant, "observed");
  assert.deepEqual(second, first);
  host.prStatus = async () => assert.fail();
  assert.deepEqual(await observe(request), first);
});

// A host failure must leave this identity free for the next successful read.
test("only lost access is distinguished from a failed read", async () => {
  const { host, store, observe } = fixture();
  const ok = host.prStatus;
  const denied = { variant: "unavailable", reason: "access_withdrawn" };
  for (const [error, expected] of [
    [{ kind: "unavailable", statusCode: null, retryable: true, reason: "timeout" }, unreadable],
    [{ kind: "not_found", resource: "pr", ref: "7" }, unreadable],
    [{ kind: "auth_failed", reason: "refused" }, denied],
    [{ kind: "not_found", resource: "repo", ref: "repo" }, denied],
  ] as const) {
    host.prStatus = async () => ({ ok: false, error });
    assert.deepEqual(await observe(request), expected);
    assert.equal(store.observations.size, 0);
  }
  host.prStatus = ok;
  assert.equal((await observe(request)).variant, "observed");
});

// Combining two commits could credit a change with another one's passing checks.
for (const twice of [false, true])
  test(`a head that moves ${twice ? "twice" : "once"} gets one fresh read`, async () => {
    const { host, store, observe } = fixture();
    host.prStatus = async () => ({
      ok: true,
      value: { ...open, headSha: twice || store.targets.length === 0 ? base : head },
    });
    const result = await observe(request);
    if (twice) assert.deepEqual(result, unreadable);
    else assert.partialDeepStrictEqual(result, { variant: "observed", headRevision: head });
    assert.equal(store.targets.length, 2);
    assert.equal(store.observations.size, twice ? 0 : 1);
  });

// The host answers the reads one after the other. Each can show a push, a new target branch or a merge that came between.
for (const [what, change] of [
  ["head of the pull request", { pr_state: pull({ headSha: base }) }],
  ["target branch", { pr_state: pull({ baseRef: "side" }) }],
  ["state", { pr_state: pull({ state: "closed", merged: true }) }],
  ["branch", { ref_state: { status: "known", state: "present", sha: base } }],
] as const)
  test(`another ${what} in the second read is never stored`, async () => {
    const { store, observe } = fixture();
    store.live = { ...store.live, ...change };
    assert.deepEqual(await observe(request), unreadable);
    assert.equal(store.targets.length, 2);
    assert.equal(store.observations.size, 0);
  });

// The connector can detect either a head change or a review change during its own read.
for (const error of [
  { kind: "precondition_failed", expected: base, actual: head },
  { kind: "conflict", resource: "pr", reason: "changed" },
] as const)
  test(`a status reporting ${error.kind} is read just once more`, async () => {
    const { host, observe } = fixture();
    let calls = 0;
    host.prStatus = async () => (++calls === 1 ? { ok: false, error } : { ok: true, value: open });
    assert.equal((await observe(request)).variant, "observed");
    assert.equal(calls, 2);
  });

// A missing permission cannot prove that the branch has no protection or no checks.
test("unreadable rules, checks and base stay unknown", async () => {
  const { host, observe, store } = fixture();
  const unknown = { status: "unknown", reason: "missing_permission" } as const;
  host.mergeRule = async () => ({ ok: false, error: { kind: "permission_denied", reason: "rules" } });
  host.prStatus = async () => ({ ok: true, value: { ...open, reviewDecision: "none" } });
  store.live = { ...store.live, base_ref: unknown, checks_on_head: unknown };
  assert.partialDeepStrictEqual(await observe(request), {
    variant: "observed",
    status: { review: "unknown", checks: "unknown", baseRevision: null, requiresUpToDate: "unknown", route: "unknown" },
  });
});

// Only the host knows whether a particular approval counts under its rules.
test("an approval alone cannot satisfy a protected branch", async () => {
  for (const [reviewDecision, requiredApprovals, review] of [
    ["approved", 1, "unknown"],
    ["none", 1, "missing"],
    ["none", 0, "enough"],
    ["changes_requested", 0, "changes_requested"],
  ] as const) {
    const { host, observe } = fixture();
    host.prStatus = async () => ({ ok: true, value: { ...open, reviewDecision, mergeability: "blocked" } });
    host.mergeRule = async () => ({ ok: true, value: { ...rule, requiredApprovals } });
    assert.partialDeepStrictEqual(await observe(request), { variant: "observed", status: { review } });
  }
});

// The host counts the approval for the branch that the pull request points at, which can ask for less.
test("an approval for another target branch doesn't satisfy the approved one", async () => {
  const { host, store, observe } = fixture();
  host.prStatus = async () => ({ ok: true, value: { ...open, baseRef: "side" } });
  store.live = { ...store.live, pr_state: pull({ baseRef: "side" }) };
  assert.partialDeepStrictEqual(await observe(request), { targetBranch: "side", status: { review: "unknown" } });
});

// An operation key cannot authorize a look at another item's pull request.
test("only this item's completed publication can be observed", async () => {
  const { store, observe, host } = fixture();
  host.prStatus = async () => assert.fail();
  assert.ok(store.published);
  store.published.itemId = "other";
  await assert.rejects(observe(request), { code: "invalid_request" });
  store.published = null;
  await assert.rejects(observe(request), { code: "invalid_request" });
  const targeted = { ...request, prNumber: 7 };
  await assert.rejects(observe(targeted), { code: "invalid_request" });
});

// A reused ID must never return the answer to a different question.
test("the request ID binds the operation and stage", async () => {
  const { observe } = fixture();
  await observe(request);
  for (const change of [{ operationKey: "other" }, { stageId: "other" }])
    await assert.rejects(observe({ ...request, ...change }), { code: "IDEMPOTENCY_CONFLICT" });
});

// A stored answer decides about a merge later, so one that belongs elsewhere or has an older shape must not be used.
test("a stored answer of another request or shape is refused", async () => {
  const { store, observe } = fixture();
  const result = await observe(request);
  for (const change of [{ observationId: "other" }, { targetBranch: undefined }]) {
    store.observations.set(stage.requestId, { request, result: { ...result, ...change } });
    await assert.rejects(observe(request), { code: "invalid_request", details: ["stored_observation"] });
  }
});

// The log of a failed run can only be fetched by its ID, and a later read of the host can show another run.
test("a failed check is kept with its run and the repository's visibility", async () => {
  const { store, observe } = fixture();
  const entry = {
    name: "test",
    kind: "check_run",
    status: "completed",
    conclusion: "failure",
    appId: 1,
    suiteId: 2,
    checkRunId: 3,
  } as const;
  const pending = { name: "deploy", kind: "commit_status", status: "in_progress", conclusion: "pending" } as const;
  const queued = { name: "slow", kind: "check_run", status: "queued", conclusion: null } as const;
  const checks = {
    headSha: head,
    overall: "failed",
    awaited: "ci_failed:test",
    entries: [entry, pending, queued],
  } as const;
  const known = { status: "known", ownerType: "User", defaultBranch: "main" } as const;
  const read = {
    shipRecord: async () => {
      const [body] = [...store.observations.values()].slice(-1);
      return body === undefined ? null : { body };
    },
  };
  const unknown = { status: "unknown", reason: "missing_permission" } as const;
  assert.equal(await readFailedChecks(read, request), null);
  for (const [repo_visibility, publicVisibility] of [
    [{ ...known, visibility: "public" }, true],
    [{ ...known, visibility: "private" }, false],
    [unknown, false],
  ] as const) {
    store.observations.clear();
    const given = { ...checks, token: "secret", entries: [{ ...entry, log: "text" }, pending, queued] };
    store.live = { ...store.live, repo_visibility, checks_on_head: { status: "known", checks: given } };
    const observation = await observe(request);
    assert.deepEqual(await readFailedChecks(read, request), { observation, checks, publicVisibility });
    assert.equal(await readFailedChecks(read, { ...request, itemId: "other" }), null);
  }
  const result = await observe(request);
  const suite = { ...checks, entries: [], failedSuites: [{ id: 2, conclusion: "failure" }] };
  const evidence = { checks: suite, publicVisibility: false, observation: "other" };
  store.observations.set(stage.requestId, { request, result, evidence });
  assert.deepEqual(await readFailedChecks(read, request), {
    observation: result,
    checks: suite,
    publicVisibility: false,
  });
  for (const damaged of [
    undefined,
    { checks },
    { checks: { ...checks, headSha: base }, publicVisibility: true },
    { checks: { ...checks, entries: [] }, publicVisibility: true },
    { checks: { ...checks, entries: [null] }, publicVisibility: true },
    { checks: { ...suite, failedSuites: [null] }, publicVisibility: true },
    { checks: { ...suite, failedSuites: [{ id: 2 }] }, publicVisibility: true },
    { checks: { ...checks, entries: [{ name: "test" }] }, publicVisibility: true },
    ...[{ status: undefined }, { conclusion: undefined }, { conclusion: "bogus" }, { kind: "other" }].map((change) => ({
      checks: { ...checks, entries: [entry, { ...pending, conclusion: "failure", ...change }] },
      publicVisibility: true,
    })),
    { checks: { ...checks, entries: [{ ...entry, checkRunId: "3" }] }, publicVisibility: true },
    ...["success", "pending", "bogus"].map((conclusion) => ({
      checks: { ...checks, entries: [{ ...entry, conclusion }] },
      publicVisibility: true,
    })),
  ]) {
    store.observations.set(stage.requestId, { request, result, evidence: damaged });
    await assert.rejects(readFailedChecks(read, request), { details: ["stored_observation"] });
  }
  store.observations.clear();
  store.live = {
    ...store.live,
    checks_on_head: { status: "known", checks: { headSha: head, overall: "green", entries: [entry] } },
  };
  await observe(request);
  assert.equal(await readFailedChecks(read, request), null);
});
