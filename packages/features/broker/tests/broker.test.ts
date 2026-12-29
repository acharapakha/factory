import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalScopeDigest, digest, type JsonValue, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import {
  type ChecksSummary,
  type CodeHostLiveFacts,
  type CodeHostResult,
  host_unreadable,
  type QueueStatus,
} from "@acharapakha/factory-ports/code-host";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import {
  brokerActivities,
  closeForJoin,
  readFailedMerge,
  readShipment,
  recoverShipment,
} from "../src/activities/index.ts";
import { readChange } from "../src/api/index.ts";
import { base, fixture, head, merged, old } from "./fakes.ts";

// A slow lock or push must not look like a lost worker, even when the host gives no progress reports.
test("dispatch keeps heartbeating through a slow reservation and push and stops on return", async (t) => {
  const f = fixture();
  await f.ready();
  const activity = new MockActivityEnvironment(
    { heartbeatTimeoutMs: 30_000, startToCloseTimeoutMs: 60_000 },
    { logger: temporalLog },
  );
  t.mock.timers.enable({ apis: ["setInterval"] });
  let beats = 0;
  activity.on("heartbeat", () => beats++);
  function wait() {
    const before = beats;
    t.mock.timers.tick(14_000);
    assert.ok(beats > before);
  }
  f.store.afterCommit = async () => {
    assert.ok(beats > 0);
    wait();
  };
  const push = f.host.pushBranch;
  f.host.pushBranch = async (input) => {
    for (let i = 0; i < 3; i++) wait();
    return push(input);
  };
  assert.equal((await activity.run(f.dispatch, f.request())).receiptState, "observed");
  assert.equal(f.sends.length, 1);
  const finished = beats;
  t.mock.timers.tick(30_000);
  assert.equal(beats, finished);
});

test("a dispatch scheduled before heartbeat timeouts sends no heartbeat", async () => {
  const f = fixture();
  await f.ready();
  const activity = new MockActivityEnvironment({}, { logger: temporalLog });
  let beats = 0;
  activity.on("heartbeat", () => beats++);
  assert.equal((await activity.run(f.dispatch, f.request())).receiptState, "observed");
  assert.equal(beats, 0);
});

// A single owner decision must cover the exact rendered change through a verified merge.
test("push, open, wait, merge and verify with one invocation per step", async () => {
  const f = fixture();
  await f.ready();
  const { store, reads, sends, remote } = f;
  assert.equal(reads.length, 3);
  assert.deepEqual(store.op.steps.at(-1)?.facts.conditions, [
    { variant: "base_precondition", parameters: { base } },
    { variant: "ci_green", parameters: { head } },
  ]);
  assert.equal(store.op.steps.at(-1)?.facts.headIncludesBase, true);
  assert.equal(sends.length, 0);
  await f.send("push");
  await f.send("pr");
  assert.deepEqual(sends[0], {
    repo: store.source.repo,
    branch: "factory/item",
    headSha: head,
    expectedOldSha: null,
    mirrorPath: "/checked/mirror",
  });
  assert.ok(sends[1] && "operationId" in sends[1]);
  assert.equal(sends[1].operationId, store.op.operationId);
  assert.equal(sends[1].body, "Rendered Body");
  remote.ci = "pending";
  const wait = f.request("merge");
  assert.equal((await f.dispatch(wait)).receiptState, "proposed");
  assert.equal(sends.length, 2);
  assert.equal(store.grant?.rows.length, 2);
  remote.ci = "green";
  assert.equal((await f.dispatch(wait)).receiptState, "proposed");
  await f.send("merge");
  assert.deepEqual(sends[2], {
    repo: store.source.repo,
    prNumber: 7,
    expectedHeadSha: head,
    expectedBaseRef: "main",
    expectedBaseSha: base,
    expectedPrRepresentationDigest: remote.bodyDigest,
    mergeMethod: "merge",
    requiredChecksOnHead: ["test"],
  });
  assert.equal(reads.length, 7);
  assert.ok(
    reads.every(
      (r) => r.pushedCommitTree?.mirrorPath === "/checked/mirror" && r.headSha === head && r.baseBranch === "main",
    ),
  );
  assert.deepEqual(f.reservations, ["reserved", "reserved", "reserved"]);
  assert.deepEqual(
    store.grant?.rows.map((r) => r.state),
    ["consumed", "consumed", "consumed"],
  );
  assert.equal(store.grant?.state.tag, "consumed");
  assert.equal(store.op.plan.tag, "complete");
  await assert.rejects(f.propose(), /operation_already_started/);
});

// Updating an open PR must protect both the old branch tip and the previous PR text.
test("a second pass updates the numbered PR under its previous digest", async () => {
  const f = fixture(true);
  const previous = f.remote.bodyDigest;
  await f.ready();
  f.host.openPr = async () => {
    throw new Error("must update the previous PR");
  };
  await f.send("push");
  f.remote.prHead = old;
  assert.partialDeepStrictEqual(await f.dispatch(f.request("pr")), {
    receiptState: "proposed",
    recoveryRef: "host_unreadable",
  });
  assert.equal(f.store.grant?.state.tag, "approved");
  assert.equal(f.sends.length, 1);
  f.remote.prHead = head;
  await f.send("pr");
  const [push, pr] = f.sends;
  assert.ok(push && "expectedOldSha" in push && push.expectedOldSha === old);
  assert.ok(
    pr &&
      "expectedPreviousRepresentationDigest" in pr &&
      pr.prNumber === 7 &&
      pr.expectedPreviousRepresentationDigest === previous,
  );
  assert.equal(f.store.op.verifiedPrNumber, 7);
});

test("a lagging pull request cannot hide a moved branch or an edit", async () => {
  for (const change of [{ ref: base }, { bodyDigest: digest("edited") }]) {
    const f = fixture(true);
    await f.ready();
    await f.send("push");
    f.remote.prHead = old;
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "proposed");
    Object.assign(f.remote, change);
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "denied");
    assert.equal(f.store.grant?.state.tag, "voided");
    assert.equal(f.sends.length, 1);
  }
});

// A change since the failed check must not become the text a new approval lets the worker overwrite.
test("every observation of the returned pull request must still match when proposing its update", async () => {
  for (const action of ["git_push", "update_pr", "merge"]) {
    const f = fixture(true);
    const read = f.host.liveFacts;
    f.host.liveFacts = async (target) => {
      const result = await read(target);
      if (target.effectClass !== action) return result;
      assert.ok(result.ok && result.value.pr_state.status === "known");
      const pr = { ...result.value.pr_state.pr, representationDigest: digest("edited") };
      return { ok: true, value: { ...result.value, pr_state: { status: "known", pr } } };
    };
    await assert.rejects(f.propose(), /pr_representation_changed/);
    assert.equal(f.store.operation, null);
  }
});

// The gate needs a proposal to report a moved base, even if the pull request already shows the new commit.
test("a refreshed pull request base reaches the gate and the live branch still stops the push", async () => {
  const f = fixture(true);
  f.remote.prBase = old;
  assert.deepEqual((await f.propose()).permittedNextSteps, ["assess_gate"]);
  f.store.approve();
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  const answer = await f.dispatch(f.request());
  assert.deepEqual([answer.receiptState, answer.recoveryRef], ["denied", "base_moved"]);
  assert.equal(f.sends.length, 0);
});

// Neither the old branch tip nor the previous text can be learned from the pull request being replaced.
test("an update needs both the recorded lease and a valid previous digest", async () => {
  for (const missing of ["lease", "digest", "malformed", "no PR"]) {
    const f = fixture(missing !== "no PR");
    const { source } = f.store;
    if (missing === "lease") source.expectedOldRevision = null;
    if (missing === "digest") delete source.expectedPreviousRepresentationDigest;
    if (missing === "malformed") source.expectedPreviousRepresentationDigest = "sha256:bad";
    if (missing === "no PR") source.expectedPreviousRepresentationDigest = f.remote.bodyDigest;
    await assert.rejects(f.propose(), /invalid_target/, missing);
    assert.equal(f.store.operation, null);
  }
});

// Converting the pull request to a draft withdraws it even between approval and either write.
test("a draft stops the proposal, push and update of a returned pull request", async () => {
  const draft = fixture(true);
  draft.remote.draft = true;
  await assert.rejects(draft.propose(), /pr_representation_changed/);
  for (const step of ["push", "pr"]) {
    const f = fixture(true);
    await f.ready();
    if (step === "pr") await f.send("push");
    f.remote.draft = true;
    assert.equal((await f.dispatch(f.request(step))).receiptState, "denied");
    assert.equal(f.sends.length, step === "pr" ? 1 : 0);
  }
});

// A command replay must refresh facts without allowing a change of intent or a second operation.
test("proposal replay refreshes only the planned facts and rejects conflicting keys", async () => {
  const f = fixture();
  const first = await f.propose();
  f.remote.ci = "failed";
  assert.deepEqual(await f.propose(), first);
  assert.equal(f.store.op.steps.at(-1)?.facts.checks?.status, "red");
  for (const change of [{ inputDigest: digest("different") }, { operationKey: "other" }, { effectClass: "other" }])
    await assert.rejects(f.api["effect.propose.v1"]({ ...f.proposal, ...change }), /idempotency_conflict/);
  assert.equal(f.reads.length, 6);
});

// A caller's local classification cannot hide a workflow, a stale runner or a forwarding hook.
test("active reach and human approval cover listeners as well as direct execution", async () => {
  const job = { source: "pushed", workflowPath: "build", jobId: "job", event: "push", runsOn: ["linux"] } as const;
  for (const path of ["unlisted", "stale", "forwarder", "listener", "unreadable"]) {
    const f = fixture();
    const files = path === "listener" ? [{ path: "deploy.yml", name: "Deploy" }] : [];
    const listeners = { files, digest: digest(files), incomplete: path === "unreadable" };
    f.remote.facts.triggers_executor = { status: "known", triggeredJobs: [job], listeners };
    if (path === "forwarder")
      f.remote.facts.integrations = {
        status: "known",
        appInstallations: [],
        webhooks: [{ scope: "org", id: "hook", active: true, events: ["push"] }],
      };
    const api = brokerActivities({
      ...f.deps,
      runner: () => ({ listedRunner: path !== "unlisted", probeCurrent: path !== "stale", destinationsInside: true }),
    });
    const receipt = await api["effect.propose.v1"](f.proposal);
    assert.deepEqual(receipt.permittedNextSteps, ["assess_gate"]);
    assert.equal(f.store.op.steps[0]?.destination.reach, "project_active");
    assert.equal(f.store.op.steps[0]?.decision.approval, "action");
    assert.equal((await api["effect.dispatch.v1"](f.request())).receiptState, "denied");
    assert.equal(f.sends.length, 0);
  }
});

// A failed final read cannot reuse an earlier, less restrictive decision.
test("timeout and connector failure both raise reach and prevent sending", async () => {
  for (const timeout of [false, true]) {
    const f = fixture();
    await f.ready();
    assert.equal(f.store.op.steps[0]?.destination.reach, "project_inert");
    f.host.liveFacts = async () => {
      if (timeout) throw new Error("timeout");
      return { ok: false, error: { kind: "unavailable", retryable: true, statusCode: null, reason: "offline" } };
    };
    assert.equal((await f.dispatch(f.request())).receiptState, "proposed");
    assert.equal(f.store.op.attempts.at(-1)?.snapshot?.destination.reach, "project_active");
    assert.equal(f.sends.length, 0);
  }
});

// Unlisted repositories and unsafe branches must fail before contacting even a read endpoint.
test("repository allowlist, checked mirror and base branch are mandatory", async () => {
  for (const [code, change] of [
    ["repository_not_allowed", { repo: { owner: "org", name: "other" } }],
    ["base_branch_push", { branch: "main" }],
    ["base_branch_push", { baseBranch: "factory/item" }],
    ["mirror_not_on_host", { mirror: null }],
    ["mirror_not_on_host", { mirror: { path: "/mirror", headSha: old } }],
  ] as const) {
    const f = fixture();
    Object.assign(f.store.source, change);
    await assert.rejects(f.propose(), new RegExp(code));
    assert.deepEqual(f.reads, []);
  }
  const f = fixture();
  await f.ready();
  f.store.source.mirror = null;
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.store.op.attempts[0]?.reason, "mirror_not_on_host");
  assert.equal(f.sends.length, 0);
});

// A valid digest for another scope must not authorize this step or any extra use.
test("push approval is refused for merge, another ref, and a second invocation", async () => {
  const f = fixture();
  await f.ready();
  const wrong = fixture();
  await wrong.ready();
  const request = wrong.request();
  await wrong.send("push");
  await wrong.send("pr");
  assert.equal((await wrong.dispatch({ ...request, stepId: "merge" })).receiptState, "denied");
  assert.equal(wrong.sends.length, 2);
  assert.equal(wrong.store.op.attempts.at(-1)?.reason, "scope_mismatch");
  const grant = f.store.approve();
  const { scopeDigest, ...scope } = grant.state.scope;
  const entry = scope.steps[0];
  assert.ok(entry);
  const { stepScopeDigest: prior, ...fields } = entry;
  fields.targetRef = { ...fields.targetRef, object: "other" };
  scope.steps[0] = { ...fields, stepScopeDigest: stepScopeDigest(fields) };
  grant.state = { tag: "approved", scope: { ...scope, scopeDigest: approvalScopeDigest(scope) } };
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.store.op.attempts.at(-1)?.reason, "scope_mismatch");
  f.store.approve();
  await f.send("push");
  const reads = f.reads.length;
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.reads.length, reads);
  assert.equal(f.store.op.attempts.at(-1)?.reason, "at_limit");
  assert.equal(f.sends.length, 1);
});

// A reservation in another transaction counts before a receipt exists.
test("reserved and consumed rows both exhaust the scope", async () => {
  for (const state of ["reserved", "consumed"] as const) {
    const f = fixture();
    await f.ready();
    const req = f.request();
    assert.ok(req.approval && f.store.grant);
    f.store.grant.rows.push({ ...req.approval, state });
    assert.equal((await f.dispatch(req)).receiptState, "denied");
    assert.equal(f.store.op.attempts.at(-1)?.reason, "at_limit");
    assert.equal(f.sends.length, 0);
  }
});

// Withdrawal, cancellation, stale identity and policy changes must win before reservation.
test("live authority is required under the lock", async () => {
  for (const problem of ["withdrawn", "pending", "policy", "fence", "acl", "revoked", "ineligible"]) {
    const f = fixture();
    await f.ready();
    const { store } = f;
    const grant = store.grant;
    assert.ok(grant);
    const { scope } = grant.state;
    if (problem === "withdrawn") grant.state = { tag: "voided", cause: "revoked", scope };
    if (problem === "pending") grant.state = { tag: "pending", scope };
    if (problem === "fence") store.access.identity = "fence_stale";
    if (problem === "policy") store.access.policyRevision = "next";
    if (problem === "acl") store.access.access = "acl_deny";
    if (problem === "revoked") store.access.revocationClear = false;
    if (problem === "ineligible") store.access.approverEligible = false;
    const { receiptState, recoveryRef } = await f.dispatch(f.request());
    assert.equal(receiptState, "denied", problem);
    // Only these are asked again: nothing was sent, and the operation is still whole.
    const again = problem === "withdrawn" || problem === "ineligible";
    assert.equal(recoveryRef === "approval_withdrawn", again, problem);
    if (problem === "ineligible") {
      assert.partialDeepStrictEqual(store.grant?.state, { tag: "voided", cause: "policy_tightened" });
      assert.equal(store.op.plan.tag, "planned");
    }
    assert.equal(f.sends.length, 0, problem);
    assert.deepEqual(store.grant?.rows, []);
    if (problem === "revoked") assert.equal(store.op.attempts.at(-1)?.check?.revocationClear, false);
    if (problem === "fence") assert.equal(store.op.attempts.at(-1)?.reason, "attempt_superseded");
    if (problem === "policy") assert.equal(store.grant?.state.tag, "voided");
  }
});

test("an approver who no longer counts is found before the first push also while the code host can't be read", async () => {
  const f = fixture();
  await f.ready();
  f.store.access.approverEligible = false;
  f.store.unreadable = new host_unreadable("down");
  const { receiptState, recoveryRef } = await f.dispatch(f.request());
  assert.deepEqual([receiptState, recoveryRef], ["denied", "approval_withdrawn"]);
  assert.partialDeepStrictEqual(f.store.grant?.state, { tag: "voided", cause: "policy_tightened" });
  assert.equal(f.store.op.plan.tag, "planned");
});

// Scope and dependency checks keep out-of-order and cross-item attempts from consuming authority.
test("no PR before a verified push and no dispatch for a foreign item", async () => {
  const f = fixture();
  await f.ready();
  const req = f.request();
  await assert.rejects(f.dispatch({ ...req, scope: { ...req.scope, traversalId: "other" } }), /scope_mismatch/);
  await assert.rejects(f.dispatch({ ...req, operationKey: "other" }), /scope_mismatch/);
  await assert.rejects(f.dispatch(f.request("pr")), /dependencies_not_verified/);
  assert.equal(f.store.grant?.state.tag, "approved");
  assert.equal(f.reads.length, 3);
  assert.deepEqual(f.store.grant?.rows, []);
  assert.equal(f.sends.length, 0);
});

// The owner reviewed specific bytes, recipients, provenance and revisions.
test("drift voids the decision and records the notification without a send", async () => {
  for (const field of ["body", "target", "audience", "provenance", "remote", "default", "ancestry", "binding"]) {
    const f = fixture();
    await f.ready();
    const { source, grant } = f.store;
    assert.ok(grant);
    if (field === "body") source.body = "Changed";
    if (field === "target") source.headRevision = old;
    if (field === "provenance") source.provenanceDigest = digest("other");
    if (field === "audience")
      f.remote.facts.audience = {
        status: "known",
        members: [{ accountId: "new", role: "read", affiliation: "outside" }],
        appInstallations: [],
        teams: [],
      };
    if (field === "remote") f.remote.ref = old;
    if (field === "default")
      f.remote.facts.repo_visibility = {
        status: "known",
        visibility: "private",
        ownerType: "Organization",
        defaultBranch: source.branch,
      };
    if (field === "ancestry")
      f.remote.facts.headIncludesBase = {
        status: "known",
        headSha: head,
        baseSha: base,
        baseBranch: "main",
        includesBase: false,
      };
    if (field === "binding") grant.bindingDigest = digest("changed");
    assert.equal((await f.dispatch(f.request())).receiptState, "denied", field);
    assert.equal(f.store.grant?.state.tag, "voided", field);
    assert.equal(f.store.grant?.notifications[0]?.event, "approval_voided");
    assert.equal(f.sends.length, 0, field);
  }
});

// Right after the pull request was opened, the host knows no check yet. A refusal would be final, and a merge unchecked.
test("a merge waits while no check is registered and says so", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  f.remote.ci = "none";
  const request = f.request("merge");
  const waiting = await f.dispatch(request);
  assert.partialDeepStrictEqual(waiting, { receiptState: "proposed", recoveryRef: "ci_never_started" });
  assert.equal(f.sends.length, 2);
  f.remote.ci = "green";
  assert.deepEqual(await f.dispatch(request), waiting);
  await f.send("merge");
});

const passedCheck = (name: string) =>
  ({ name, kind: "check_run", status: "completed", conclusion: "success" }) as const;
const checksOf = (checks: Partial<ChecksSummary>) => ({
  status: "known" as const,
  checks: { headSha: head, overall: "green" as const, entries: [passedCheck("test")], ...checks },
});
async function atMerge(requiredChecks = ["test"], repairsTarget?: true) {
  const f = fixture();
  Object.assign(f.store.source, { requiredChecks, ...(repairsTarget && { repairsTarget }) });
  await f.ready();
  await f.send("push");
  await f.send("pr");
  return f;
}

// The connector judges the checks. The owner must learn what a merge waited for in vain.
test("a merge waits for its checks and passes on what for", async () => {
  for (const [checks, recoveryRef] of [
    [{ overall: "pending", awaited: "ci_check_missing:ci-ok" }, "ci_check_missing:ci-ok"],
    [{ overall: "pending" }, undefined],
  ] as const) {
    const f = await atMerge(["test", "late"]);
    f.remote.facts.checks_on_head = checksOf(checks);
    const waiting = await f.dispatch(f.request("merge"));
    assert.equal(waiting.receiptState, "proposed");
    assert.equal(waiting.recoveryRef, recoveryRef);
    assert.deepEqual(f.reads.at(-1)?.requiredChecks, ["test", "late"]);
    assert.equal(f.sends.length, 2);
    delete f.remote.facts.checks_on_head;
    await f.send("merge");
  }
});

const minutes = (count: number) => count * 60_000;
/** Asks for the merge at that many minutes after the first question, with the checks in that state. */
const mergeAsker = (f: Awaited<ReturnType<typeof atMerge>>) => {
  const start = f.time.value;
  return async (minute: number, ci: typeof f.remote.ci) => {
    f.time.value = start + minutes(minute);
    f.remote.ci = ci;
    const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
    return [receiptState, recoveryRef];
  };
};
const red = ["proposed", "ci_failed:test"];
// The denial says why, because a moment later the check may run again.
const redForGood = ["denied", "ci_failed:test"];
const redTarget = {
  ok: true,
  value: { headSha: base, overall: "failed", entries: [{ ...passedCheck("test"), conclusion: "failure" }] },
} as const;

// A later failure can change how long a rerun is useful, but cannot restart the wait.
test("the latest failures set the deadline for both status and dispatch, counted from the first red", async () => {
  const failed = { ...passedCheck("build"), conclusion: "failure" } as const;
  const other = passedCheck("test");
  for (const checks of [
    { entries: [failed, { ...other, conclusion: "cancelled" }] },
    { entries: [failed], failedSuites: [{ id: 1, conclusion: "timed_out" }] },
    { entries: [failed, { ...other, conclusion: "skipped" }] }, // The project requires test to succeed.
    { entries: [] },
  ] as const) {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.remote.facts.checks_on_head = checksOf({
      overall: "failed",
      entries: [],
      failedSuites: [{ id: 1, conclusion: "failure" }],
    });
    assert.deepEqual(await ask(0, "failed"), ["proposed", "ci_failed"]);
    assert.equal(readChange(f.store.op).wait?.until, "2026-01-01T00:05:00.000Z");
    f.remote.facts.checks_on_head = checksOf({ overall: "failed", ...checks });
    assert.deepEqual(await ask(5, "failed"), ["proposed", "ci_failed"]);
    assert.equal(readChange(f.store.op).wait?.until, "2026-01-01T00:30:00.000Z");
    assert.deepEqual(await ask(30, "failed"), ["denied", "ci_failed"]);
  }
});

// Why: many changes skip jobs that they don't need, and such a job must not lengthen the wait.
test("an optional check that was skipped keeps the short wait, and one that still runs keeps the long one", async () => {
  const failed = { ...passedCheck("build"), conclusion: "failure" } as const;
  const other = passedCheck("other");
  for (const [entry, until] of [
    [{ ...other, conclusion: "skipped" }, "2026-01-01T00:05:00.000Z"],
    [{ ...other, conclusion: "neutral" }, "2026-01-01T00:05:00.000Z"],
    [{ ...other, status: "in_progress", conclusion: null }, "2026-01-01T00:30:00.000Z"],
  ] as const) {
    const f = await atMerge();
    f.remote.facts.checks_on_head = checksOf({ overall: "failed", entries: [failed, entry] });
    await mergeAsker(f)(0, "failed");
    assert.equal(readChange(f.store.op).wait?.until, until);
  }
});

// Why: once a cancelled job has run again and failed plainly, nothing is left to wait for.
test("a plain failure after a cancelled one ends the wait at once when five minutes are over", async () => {
  const f = await atMerge();
  const ask = mergeAsker(f);
  const test = passedCheck("test");
  f.remote.facts.checks_on_head = checksOf({ overall: "failed", entries: [{ ...test, conclusion: "cancelled" }] });
  assert.equal((await ask(6, "failed"))[0], "proposed");
  f.remote.facts.checks_on_head = checksOf({ overall: "failed", entries: [{ ...test, conclusion: "failure" }] });
  assert.equal((await ask(11, "failed"))[0], "denied");
});

// Why: a check can fail by chance. Without a wait, the approved change would be thrown away before anybody could run the
// check again. A merge still needs every check to be green.
test("a merge whose check failed waits under its approval and goes out once a new run is green", async () => {
  const f = await atMerge();
  const ask = mergeAsker(f);
  assert.deepEqual(await ask(0, "failed"), red);
  assert.deepEqual(await ask(4, "failed"), red);
  assert.deepEqual([f.store.grant?.state.tag, f.store.grant?.rows.length, f.sends.length], ["approved", 2, 2]);
  // The new run begins in time and may take longer than the wait.
  assert.deepEqual(await ask(4.5, "pending"), ["proposed", undefined]);
  assert.deepEqual(await ask(45, "pending"), ["proposed", undefined]);
  f.remote.ci = "green";
  await f.send("merge");
});

// Why: nobody can repair the target branch in the change, so an approved one must not be thrown away for it. A failure of
// its own must still go back to the writer, and one failed read of the target decides nothing.
test("a merge whose failed check also fails on the target waits until the target moves", async () => {
  const failed = { ...passedCheck("test"), conclusion: "failure" } as const;
  const target = (overall: ChecksSummary["overall"], ...entries: ChecksSummary["entries"]) =>
    ({ ok: true, value: { headSha: base, overall, entries } }) as const;
  const f = await atMerge();
  const ask = mergeAsker(f);
  f.remote.baseChecks = target("failed", failed);
  assert.deepEqual(await ask(0, "failed"), red);
  assert.deepEqual(await ask(6, "failed"), ["proposed", "ci_base_failed"]);
  assert.deepEqual(readChange(f.store.op).wait, { step: "proposed", kind: "checks", reason: "ci_base_failed" });
  f.remote.baseChecks = { ok: false, error: { kind: "ambiguous", operation: "read", reason: "down" } };
  assert.deepEqual(await ask(7, "failed"), ["proposed", "host_unreadable"]);
  // The same check may still fail in a run that failed elsewhere already.
  for (const open of [
    { ...failed, status: "in_progress", conclusion: null },
    { ...failed, conclusion: "pending" },
  ] as const) {
    f.remote.baseChecks = target("failed", { ...failed, name: "lint" }, open);
    assert.deepEqual(await ask(8, "failed"), ["proposed", undefined]);
  }
  f.remote.baseChecks = target("failed", failed);
  assert.deepEqual(await ask(60, "failed"), ["proposed", "ci_base_failed"]);
  assert.deepEqual([f.store.grant?.state.tag, f.sends.length], ["approved", 2]);
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  assert.deepEqual(await ask(61, "failed"), ["denied", "base_moved"]);
  assert.equal(f.sends.length, 2);

  for (const [own, repairsTarget] of [
    [target("green", passedCheck("test"))],
    [target("failed", { ...failed, name: "other" })],
    [target("failed", failed), true], // The repair would wait for itself.
  ] as const) {
    const f = await atMerge(undefined, repairsTarget);
    const ask = mergeAsker(f);
    f.remote.baseChecks = own;
    assert.deepEqual(await ask(0, "failed"), red);
    assert.deepEqual(await ask(6, "failed"), redForGood);
  }
});

// Why: a repair delivers beside another change, and the host doesn't compare the target when it merges.
test("a merge waits while another operation has a write out, unless the target has moved", async () => {
  const f = await atMerge();
  const ask = mergeAsker(f);
  f.store.otherWrite = true;
  assert.deepEqual(await ask(0, "green"), ["proposed", undefined]);
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  assert.deepEqual(await ask(1, "green"), ["denied", "base_moved"]);
  assert.deepEqual([f.store.grant?.state.tag, f.sends.length], ["voided", 2]);
});

// Why: nobody can tell from the checks when a new run began. So the last look at the failure decides, not the clock.
test("a new run that is first seen after the wait counts only if the failure wasn't read again before", async () => {
  for (const [readAgain, answer] of [
    [false, ["proposed", undefined]],
    [true, ["denied", "approval_outdated"]],
  ] as const) {
    const f = await atMerge();
    const ask = mergeAsker(f);
    assert.deepEqual(await ask(0, "failed"), red);
    if (readAgain) assert.deepEqual(await ask(5, "failed"), redForGood);
    assert.deepEqual(await ask(6, "pending"), answer);
  }
});

// Why: a list without the failed check looks green. Only the same check's own success shows that the failure is gone.
test("a failed check that is gone, skipped or replaced by another app's holds the merge back", async () => {
  const other = passedCheck("other");
  const own = { ...passedCheck("test"), appId: 7 };
  const failed = { ...own, conclusion: "failure" } as const;
  for (const [before, after] of [
    [[failed, other], [other]],
    [
      [failed, other],
      [{ ...own, conclusion: "skipped" }, other],
    ],
    [
      [failed, other],
      [{ ...own, appId: 8 }, other],
    ],
    [
      [failed, other],
      [{ name: "test", kind: "commit_status", status: "completed", conclusion: "success" }, other],
    ],
    // Two workflows may name a job alike.
    [[failed, own], [own]],
  ] as const) {
    const f = await atMerge([]);
    const look = async (minute: number, overall: "failed" | "green", entries: ChecksSummary["entries"]) => {
      f.time.value += minutes(minute);
      f.remote.facts.checks_on_head = checksOf({ overall, entries });
      const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
      return [receiptState, recoveryRef];
    };
    assert.deepEqual(await look(0, "failed", before), ["proposed", "ci_failed"]);
    assert.deepEqual(await look(1, "green", after), ["proposed", "ci_check_missing:test"]);
    f.store.operation = JSON.parse(JSON.stringify(f.store.op));
    assert.deepEqual(await look(40, "green", after), ["proposed", "ci_check_missing:test"]);
    assert.deepEqual([f.sends.length, f.store.grant?.state.tag], [2, "approved"]);
    assert.deepEqual(await look(1, "green", [own, own, other]), ["observed", undefined]);
    assert.equal(f.sends.length, 3);
  }
});

// Why: while a new suite waits, the checks count as running. A failure that was seen meanwhile must not be forgotten.
test("a check that failed while others wait has to pass itself, and its time begins only when all are over", async () => {
  const failed = { ...passedCheck("test"), conclusion: "failure" } as const;
  const running = { ...passedCheck("test"), status: "in_progress", conclusion: null } as const;
  const other = passedCheck("other");
  // Two workflows may name a job alike, and one of them can still run.
  for (const [before, passed] of [
    [[failed, other], 1],
    [[failed, running, other], 2],
  ] as const) {
    const f = await atMerge([]);
    const look = async (minute: number, overall: "pending" | "failed" | "green", entries: ChecksSummary["entries"]) => {
      f.time.value += minutes(minute);
      f.remote.facts.checks_on_head = checksOf({ overall, entries });
      const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
      return [receiptState, recoveryRef];
    };
    const own = Array.from({ length: passed }, () => passedCheck("test"));
    assert.deepEqual(await look(0, "pending", before), ["proposed", undefined]);
    assert.deepEqual(await look(40, "failed", [failed, other]), ["proposed", "ci_failed"]);
    assert.deepEqual(await look(1, "green", [...own.slice(1), other]), ["proposed", "ci_check_missing:test"]);
    assert.deepEqual(await look(1, "green", [...own, other]), ["observed", undefined]);
  }
});

// Why: each new run that fails would otherwise start the time again, and the item would hold its project for hours.
test("the time counts from the first failure, also after a restart and over other runs", async () => {
  for (const last of [5, 45]) {
    const f = await atMerge();
    const ask = mergeAsker(f);
    assert.deepEqual(await ask(0, "failed"), red);
    assert.deepEqual(await ask(1, "pending"), ["proposed", undefined]);
    // Nothing but the stored record is left.
    f.store.operation = JSON.parse(JSON.stringify(f.store.op));
    assert.deepEqual(await ask(3, "failed"), red);
    assert.deepEqual(await ask(4, "pending"), ["proposed", undefined]);
    assert.deepEqual(await ask(last, "failed"), redForGood);
    // The checks say nothing against what the owner approved.
    assert.equal(f.store.grant?.state.tag, "approved");
    // A green run comes too late now.
    assert.deepEqual(await ask(last + 1, "green"), ["denied", "approval_outdated"]);
    assert.equal(f.sends.length, 2);
  }
});

// Why: only a failed check is worth the wait. What makes the approval worthless must not be hidden by it.
test("nothing else that stops a merge waits for a failed check", async () => {
  for (const change of ["base", "head", "closed", "withdrawn"]) {
    const f = await atMerge();
    const ask = mergeAsker(f);
    assert.deepEqual(await ask(0, "failed"), red);
    const read = await f.host.liveFacts({ ...f.reads.at(-1), prNumber: 7 } as (typeof f.reads)[number]);
    assert.ok(read.ok && read.value.pr_state.status === "known" && f.store.grant);
    if (change === "base") f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    if (change === "head") f.remote.ref = old;
    if (change === "closed")
      f.remote.facts.pr_state = { status: "known", pr: { ...read.value.pr_state.pr, state: "closed" } };
    if (change === "withdrawn") f.store.access = { ...f.store.access, revocationClear: false };
    assert.equal((await ask(1, "failed"))[0], "denied", change);
    assert.equal(f.sends.length, 2);
  }
});

// Why: without a reason, the owner is told that the code host refused, and looks for the cause in the wrong place.
test("a merge that the broker denies itself says why", async () => {
  type Fixture = Awaited<ReturnType<typeof atMerge>>;
  const cases: Record<string, readonly [string, (f: Fixture) => void]> = {
    paused: ["access_withdrawn", ({ store }) => Object.assign(store.access, { revocationClear: false })],
    "a stale caller": ["access_withdrawn", ({ store }) => Object.assign(store.access, { identity: "fence_stale" })],
    forbidden: ["access_withdrawn", ({ store }) => Object.assign(store.access, { access: "acl_deny" })],
    "new settings": ["policy_changed", ({ store }) => Object.assign(store.access, { policyRevision: "next" })],
    "a withdrawn approval": [
      "approval_outdated",
      ({ store }) => {
        assert.ok(store.grant);
        store.grant.state = { tag: "voided", cause: "revoked", scope: store.grant.state.scope };
      },
    ],
    "another text": ["approval_outdated", ({ store }) => Object.assign(store.source, { body: "Changed" })],
  };
  for (const [name, [reason, change]] of Object.entries(cases)) {
    const f = await atMerge();
    change(f);
    const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
    assert.deepEqual([receiptState, recoveryRef], ["denied", reason], name);
    assert.equal(f.sends.length, 2, name);
  }
});

// Why: a finished ticket must not end because a program's approval stopped counting. The merge waits, sends nothing, and
// goes on under the same approval once it counts again.
test("a merge whose approver no longer counts is held until they do", async () => {
  const f = await atMerge();
  Object.assign(f.store.access, { approverEligible: false });
  const held = f.request("merge");
  const sizes = new Set<number>();
  for (let ask = 0; ask < 48; ask += 1) {
    // A code host that can't be read meanwhile doesn't turn it into a wait that ends.
    if (ask === 20) f.store.unreadable = new host_unreadable("down");
    if (ask === 30) delete f.store.unreadable;
    const { receiptState, recoveryRef } = await f.dispatch(held);
    assert.deepEqual([receiptState, recoveryRef], ["proposed", "approval_held"]);
    assert.deepEqual(readChange(f.store.op).wait, { step: "proposed", kind: "approval" });
    if (ask < 20 || ask >= 30) sizes.add(JSON.stringify(f.store.op).length);
  }
  assert.equal(sizes.size, 1, "the stored operation doesn't grow");
  assert.equal(f.store.grant?.state.tag, "approved");
  assert.equal(f.sends.length, 2);
  Object.assign(f.store.access, { approverEligible: true });
  // The held attempt only says that the hold is over. A new one sends.
  const over = await f.dispatch(held);
  assert.deepEqual([over.receiptState, over.recoveryRef], ["proposed", undefined]);
  assert.deepEqual(await f.dispatch(held), over);
  assert.equal(f.sends.length, 2);
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "observed");
  assert.equal(f.sends.length, 3);
});

// Why: a change that is ruled out while its approver is missing must not be merged later under the same approval, only
// because it was put back in the meantime. The hold must not hide a failure that the agent can repair either.
test("a hold still ends for what rules the change out, and putting it back doesn't revive the approval", async () => {
  type Fixture = Awaited<ReturnType<typeof atMerge>>;
  const moved: CodeHostLiveFacts["base_ref"] = { status: "known", state: "present", sha: old };
  const cases: [string, string, (f: Fixture) => void, (f: Fixture) => void][] = [
    [
      "the target moved",
      "base_moved",
      (f) => Object.assign(f.remote.facts, { base_ref: moved }),
      (f) => delete f.remote.facts.base_ref,
    ],
    ["a draft", "approval_outdated", (f) => (f.remote.draft = true), (f) => (f.remote.draft = false)],
    [
      "other settings",
      "policy_changed",
      (f) => (f.store.access.policyRevision = "next"),
      (f) => (f.store.access.policyRevision = "policy"),
    ],
    [
      "other settings and no code host",
      "policy_changed",
      (f) => {
        f.store.access.policyRevision = "next";
        f.store.unreadable = new host_unreadable("down");
      },
      (f) => {
        f.store.access.policyRevision = "policy";
        delete f.store.unreadable;
      },
    ],
  ];
  for (const [name, reason, change, undo] of cases) {
    const f = await atMerge();
    f.store.access.approverEligible = false;
    const held = f.request("merge");
    assert.equal((await f.dispatch(held)).recoveryRef, "approval_held", name);
    change(f);
    const { receiptState, recoveryRef } = await f.dispatch(held);
    assert.deepEqual([receiptState, recoveryRef], ["denied", reason], name);
    assert.equal(f.store.grant?.state.tag, "voided", name);
    undo(f);
    f.store.access.approverEligible = true;
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied", name);
    assert.equal(f.sends.length, 2, name);
  }
  const f = await atMerge();
  f.store.access.approverEligible = false;
  f.remote.ci = "failed";
  const held = f.request("merge");
  assert.equal((await f.dispatch(held)).recoveryRef, "approval_held");
  f.time.value += minutes(5);
  assert.deepEqual((await f.dispatch(held)).recoveryRef, "ci_failed:test");
});

// Why: the answer to a merge can get lost, and the merge can still land while its approval is held. It is done then, so it
// must be adopted, although its checks are red by now. The held attempt itself may not reserve.
test("a merge that lands late during a hold is adopted by a new attempt", async () => {
  const f = await atMerge();
  const { mergePr, liveFacts } = f.host;
  f.host.mergePr = async () => {
    throw new Error("lost");
  };
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "uncertain");
  const show = f.hide();
  f.time.value += minutes(5);
  assert.partialDeepStrictEqual(await f.probe("merge", "reconciling"), { variant: "absent", authoritative: true });
  show();
  f.host.mergePr = mergePr;
  f.store.access.approverEligible = false;
  f.remote.ci = "failed";
  const held = f.request("merge");
  assert.equal((await f.dispatch(held)).recoveryRef, "approval_held");
  f.time.value += minutes(5);
  f.host.liveFacts = async (target) => {
    const read = await liveFacts(target);
    assert.ok(read.ok && read.value.pr_state.status === "known");
    const pr = { ...read.value.pr_state.pr, state: "closed", merged: true } as const;
    return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
  };
  const over = await f.dispatch(held);
  assert.deepEqual([over.receiptState, over.recoveryRef], ["proposed", undefined]);
  // Its answer leads to the probe, which proves the merge.
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "uncertain");
  assert.partialDeepStrictEqual(await f.probe("merge", "reconciling"), { variant: "present_matching" });
});

const proofRequest = (operationId: string, dispatchAttemptId: string) => ({
  projectId: "project",
  itemId: "item",
  traversalId: "pass",
  operationId,
  approvalId: "approval",
  dispatchAttemptId,
});

// The writing pass needs the exact check identity. A waiting answer, even with the same reason, proves nothing.
test("only the final denial proves which checks failed on the approved pull request", async (t) => {
  const f = await atMerge();
  const waiting = f.request("merge");
  f.remote.ci = "failed";
  await f.dispatch(waiting);
  f.time.value += minutes(5);
  const request = f.request("merge");
  const { checks } = checksOf({
    overall: "failed",
    entries: [{ ...passedCheck("test / unit"), checkRunId: 12, suiteId: 23, appId: 34, conclusion: "failure" }],
    failedSuites: [{ id: 23, conclusion: "failure" }],
  });
  f.remote.facts.checks_on_head = { status: "known", checks };
  assert.equal((await f.dispatch(request)).receiptState, "denied");
  const key = proofRequest(request.operationId, request.dispatchAttemptId);
  const { op } = f.store;
  assert.deepEqual(readFailedMerge(op, key), {
    repo: f.store.source.repo,
    branch: "factory/item",
    headRevision: head,
    baseBranch: "main",
    baseRevision: base,
    prNumber: 7,
    representationDigest: f.remote.bodyDigest,
    checks,
    observedAt: new Date(f.time.value).toISOString(),
    publicVisibility: false,
  });
  assert.equal(f.store.grant?.rows.length, 2);
  assert.equal(readFailedMerge(op, { ...key, dispatchAttemptId: waiting.dispatchAttemptId }), null);
  for (const field of Object.keys(key)) assert.equal(readFailedMerge(op, { ...key, [field]: "other" }), null, field);
  // A second ask after the end is denied too, but did not end the operation.
  const again = f.request("merge");
  await f.dispatch(again);
  assert.equal(readFailedMerge(f.store.op, proofRequest(again.operationId, again.dispatchAttemptId)), null);
  assert.ok(readFailedMerge(f.store.op, key));
  assert.equal(readFailedMerge({ ...op, verifiedPrNumber: 8 }, key), null);
  assert.equal(readFailedMerge({ ...op, source: { ...op.source, baseRevision: old } }, key), null);
  assert.equal(readFailedMerge({ ...op, plan: { ...op.plan, tag: "needs_owner" } }, key), null);
  const late = structuredClone(op);
  const prior = late.attempts.find((a) => a.request.dispatchAttemptId === waiting.dispatchAttemptId);
  assert.ok(prior);
  Object.assign(prior, { receipt: { prNumber: 7, mergeCommitSha: old } });
  assert.equal(readFailedMerge(late, key), null);
  assert.equal(readFailedMerge({ ...op, redSince: new Date(f.time.value).toISOString() }, key), null);
  for (const [field, value] of Object.entries({
    state: "closed",
    merged: true,
    draft: true,
    headSha: old,
    operationKey: "other",
  })) {
    await t.test(`rejects a mismatched ${field}`, () => {
      const copy = structuredClone(op);
      const attempt = copy.attempts.at(-1);
      assert.ok(attempt?.check && attempt.snapshot);
      const { check, snapshot } = attempt;
      const pull = snapshot.live?.pr_state;
      assert.ok(pull?.status === "known" && snapshot.facts.checks);
      Object.assign(field === "operationKey" ? check : pull.pr, { [field]: value });
      // Keep the evidence consistent so only the wrong field can invalidate the proof.
      const factsRevision = digest([copy.proposal.operationKey, request.stepId, snapshot.live as JsonValue]);
      snapshot.facts.checks.evidenceRef = factsRevision;
      check.destination.factsRevision = factsRevision;
      assert.equal(readFailedMerge(copy, key), null);
    });
  }
  for (const step of op.plan.steps) {
    const steps = op.plan.steps.map((s) => (s === step ? { ...s, receipt: { ...s.receipt, tag: "uncertain" } } : s));
    assert.equal(readFailedMerge({ ...op, plan: { ...op.plan, steps } }, key), null);
  }
});

// A red check can appear between reservation and the write. Only a host refusal counts as a call.
for (const [reason, attempts] of [
  ["ci_not_green_on_head", 0],
  ["host_refused_merge", 1],
] as const) {
  test(`a late failure after ${reason} releases the merge and replays its denial`, async () => {
    const f = await atMerge();
    assert.deepEqual(await mergeAsker(f)(0, "failed"), red);
    f.time.value += minutes(31);
    f.remote.ci = "green";
    f.host.mergePr = async () => {
      f.remote.ci = "failed";
      return { ok: false, error: { kind: "precondition_failed", reason, expected: "green", actual: "failed" } };
    };
    const request = f.request("merge");
    const denied = await f.dispatch(request);
    assert.deepEqual([denied.receiptState, denied.recoveryRef], redForGood);
    f.remote.ci = "green";
    assert.deepEqual(await f.dispatch(request), denied);
    const { op, grant } = f.store;
    const key = proofRequest(request.operationId, request.dispatchAttemptId);
    assert.equal(readFailedMerge(op, key)?.checks.overall, "failed");
    assert.equal(op.plan.tag, "superseded_by_route");
    assert.partialDeepStrictEqual(op.plan.steps.at(-1)?.receipt, { tag: "denied", cause: "condition_unmet", attempts });
    assert.deepEqual(
      grant?.rows.map((r) => r.state),
      ["consumed", "consumed", "released"],
    );
    assert.equal(grant?.state.tag, "approved");
    assert.partialDeepStrictEqual(op.attempts.at(-1), {
      check: { result: "allowed" },
      snapshot: { facts: { checks: { status: "green" } } },
      refusal: { reason, snapshot: { facts: { checks: { status: "red" } } } },
    });
  });
}

// A failure at the same time as a change of authority cannot stand in for the reason the merge stopped.
for (const change of ["audience", "approval", "source", "access", "policy", "head"] as const) {
  test(`a late red check cannot explain a refusal after a change of ${change}`, async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    assert.deepEqual(await ask(0, "failed"), red);
    f.host.mergePr = async () => {
      f.remote.ci = "failed";
      if (change === "audience")
        f.remote.facts.repo_visibility = {
          status: "known",
          visibility: "public",
          ownerType: "Organization",
          defaultBranch: "main",
        };
      if (change === "approval" && f.store.grant) f.store.grant.bindingDigest = digest("changed");
      if (change === "source") f.store.source.body = "Changed";
      if (change === "access") f.store.access.revocationClear = false;
      if (change === "policy") f.store.access.policyRevision = "new";
      if (change === "head") f.remote.checksHead = old;
      return {
        ok: false,
        error: { kind: "precondition_failed", reason: "ci_not_green_on_head", expected: "green", actual: "failed" },
      };
    };
    const reason =
      change === "access" ? "access_withdrawn" : change === "policy" ? "policy_changed" : "approval_outdated";
    assert.deepEqual(await ask(31, "green"), ["denied", reason]);
    assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
    assert.notEqual(f.store.op.plan.tag, "superseded_by_route");
  });
}

// Why: an ask can lie in the queue while the worker is off. The owner was told that nothing is merged after that time.
test("a step whose time is over isn't sent, and may be asked for again", async () => {
  const f = await atMerge();
  const end = f.time.value + minutes(10);
  f.store.waitsUntil = new Date(end).toISOString();
  const ask = async (minute: number, ci: typeof f.remote.ci = "green") => {
    f.time.value = end + minutes(minute);
    f.remote.ci = ci;
    const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
    return [receiptState, recoveryRef];
  };
  assert.deepEqual(await ask(0), ["proposed", undefined]);
  assert.deepEqual(await ask(5, "failed"), red);
  assert.deepEqual([f.sends.length, f.store.grant?.state.tag], [2, "approved"]);
  assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
  assert.deepEqual(await ask(-1), ["observed", undefined]);
  assert.equal(f.sends.length, 3);
});

// Why: the last look and the call are two moments, and the record between them can take a while.
test("a step whose time ends while the last look is stored isn't sent", async () => {
  const f = await atMerge();
  f.store.waitsUntil = new Date(f.time.value + 1000).toISOString();
  // The first record is the reservation, the second one the last look.
  f.store.afterCommit = async () => {
    f.store.afterCommit = async () => {
      f.time.value += 1000;
    };
  };
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "uncertain");
  assert.equal(f.sends.length, 2);
});

// Why: a check can fail between the last look and the merge. The connector sees it first, and it is the same wait.
test("a check that fails just before the merge starts the same wait", async () => {
  const f = await atMerge();
  const { mergePr } = f.host;
  f.host.mergePr = async () => {
    f.remote.ci = "failed";
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "ci_not_green_on_head", expected: "green", actual: "failed" },
    };
  };
  const ask = mergeAsker(f);
  assert.deepEqual(await ask(0, "green"), red);
  assert.equal(readChange(f.store.op).wait?.until, "2026-01-01T00:05:00.000Z");
  f.host.mergePr = mergePr;
  assert.deepEqual(await ask(4, "failed"), red);
  assert.deepEqual(await ask(5, "failed"), redForGood);
});

// Why: somebody can run the check again in the moment between the connector's look and the broker's. Without what the
// connector saw, the failure would count from its next one, and nobody would miss the check if it went away.
test("a failure that only the connector saw counts from then on", async () => {
  const f = await atMerge();
  const { mergePr } = f.host;
  f.host.mergePr = async () => {
    f.remote.ci = "pending";
    const entries = [{ ...passedCheck("test"), conclusion: "failure" }, passedCheck("other")] as const;
    const { checks } = checksOf({ overall: "failed", entries });
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "ci_not_green_on_head", expected: "a", actual: "b", checks },
    };
  };
  const ask = mergeAsker(f);
  assert.deepEqual(await ask(0, "green"), ["proposed", undefined]);
  f.host.mergePr = mergePr;
  f.remote.facts.checks_on_head = checksOf({ entries: [passedCheck("other")] });
  assert.deepEqual(await ask(1, "green"), ["proposed", "ci_check_missing:test"]);
  delete f.remote.facts.checks_on_head;
  assert.deepEqual(await ask(4, "failed"), red);
  assert.deepEqual(await ask(5, "failed"), redForGood);
});

// Why: a known move stops the push and merge even while ancestry is unreadable. The pull request can wait for
// that reading, but a missing branch stops every step.
test("a moved or missing target is distinguished from one that cannot be read", async () => {
  const ancestry = { status: "unknown", reason: "ancestry_unverified" } as const;
  const wait = ["proposed", "host_unreadable", "approved"] as const;
  const deny = ["denied", "base_moved", "voided"] as const;
  for (const step of ["push", "pr", "merge"]) {
    for (const [base_ref, expected] of [
      [{ status: "known", state: "present", sha: old }, step === "pr" ? wait : deny],
      [{ status: "known", state: "absent" }, deny],
      [{ status: "unknown", reason: "timeout" }, wait],
    ] as const) {
      const f = fixture();
      await f.ready();
      if (step !== "push") await f.send("push");
      if (step === "merge") await f.send("pr");
      const { length } = f.sends;
      Object.assign(f.remote.facts, { base_ref, headIncludesBase: ancestry });
      const request = f.request(step);
      const answer = await f.dispatch(request);
      const [state, reason, approval] = expected;
      assert.deepEqual([step, answer.receiptState, answer.recoveryRef], [step, state, reason]);
      assert.deepEqual(await f.dispatch(request), answer);
      assert.equal(f.store.grant?.state.tag, approval);
      if (f.store.grant?.state.tag === "voided") assert.equal(f.store.grant.state.cause, "target_changed");
      assert.equal(f.sends.length, length);
    }
  }
});

// Why: the branch can move between the last check and the merge. The connector sees it first, and it is the same end.
test("a target branch that moved just before the merge voids the approval and says so", async () => {
  const f = await atMerge();
  f.host.mergePr = async () => ({
    ok: false,
    error: { kind: "precondition_failed", reason: "base_sha_moved", expected: "a", actual: "b" },
  });
  const request = f.request("merge");
  const answer = await f.dispatch(request);
  assert.deepEqual([answer.receiptState, answer.recoveryRef], ["denied", "base_moved"]);
  assert.deepEqual(await f.dispatch(request), answer);
  assert.equal(f.store.grant?.state.tag === "voided" && f.store.grant.state.cause, "target_changed");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
});

const unknown = { status: "unknown", reason: "upstream_error" } as const;
// A busy host says nothing about the target. Taking that for a change would void an approval the owner has given.
test("a step whose facts can't be read waits under its approval", async () => {
  for (const step of ["push", "pr", "merge"]) {
    const facts = ["repo_visibility", "ref_state", "headIncludesBase", "audience", "integrations", "triggers_executor"];
    if (step === "merge") facts.push("pr_state", "checks_on_head");
    for (const fact of ["error", "exception", ...facts]) {
      const f = fixture();
      await f.ready();
      if (step !== "push") await f.send("push");
      if (step === "merge") await f.send("pr");
      const { liveFacts } = f.host;
      if (fact === "error")
        f.host.liveFacts = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
      else if (fact === "exception") f.host.liveFacts = () => Promise.reject(new Error("lost"));
      else Object.assign(f.remote.facts, { [fact]: unknown });
      const { length } = f.sends;
      const waiting = await f.dispatch(f.request(step));
      assert.partialDeepStrictEqual(waiting, { receiptState: "proposed", recoveryRef: "host_unreadable" }, fact);
      assert.equal(f.store.grant?.state.tag, "approved", fact);
      assert.equal(f.sends.length, length);
      f.host.liveFacts = liveFacts;
      f.remote.facts = {};
      await f.send(step);
    }
  }
});

// Why: the copy of the commits is read again before each step. A failed read says nothing about the change, so the
// approval has to stay, and the workflow's own limit of two hours has to count.
test("a step whose commits can't be read waits under its approval, and a withdrawn approval still stops it", async () => {
  for (const step of ["push", "pr", "merge"]) {
    const f = fixture();
    await f.ready();
    if (step !== "push") await f.send("push");
    if (step === "merge") await f.send("pr");
    const { length } = f.sends;
    f.store.unreadable = new host_unreadable("not now");
    const waiting = await f.dispatch(f.request(step));
    assert.partialDeepStrictEqual(waiting, { receiptState: "proposed", recoveryRef: "host_unreadable" }, step);
    assert.equal(f.store.grant?.state.tag, "approved", step);
    assert.equal(f.sends.length, length);
    delete f.store.unreadable;
    await f.send(step);
  }
  const f = fixture();
  await f.ready();
  // The step still names its approval, so only the withdrawal can stop it.
  const request = f.request("push");
  assert.ok(request.approval && f.store.grant);
  f.store.grant.state = { tag: "voided", cause: "revoked", scope: f.store.grant.state.scope };
  f.store.unreadable = new host_unreadable("not now");
  assert.equal((await f.dispatch(request)).receiptState, "denied");
  assert.equal(f.sends.length, 0);
});

// If the change were undone while the host is busy, the old approval would merge something its owner never saw like that.
test("a known change voids at once, whatever else can't be read", async () => {
  for (const change of ["head", "base", "text", "draft", "closed"]) {
    const f = await atMerge();
    const read = await f.host.liveFacts({ ...f.reads.at(-1), prNumber: 7 } as (typeof f.reads)[number]);
    assert.ok(read.ok && read.value.pr_state.status === "known");
    const { pr } = read.value.pr_state;
    const more = {
      head: { headSha: old },
      base: { baseSha: old },
      text: { representationDigest: digest("other") },
      draft: { draft: true },
      closed: { state: "closed" as const },
    }[change];
    Object.assign(f.remote.facts, { checks_on_head: unknown, ref_state: unknown, audience: unknown });
    f.remote.facts.pr_state = { status: "known", pr: { ...pr, ...more } };
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied", change);
    assert.equal(f.store.grant?.state.tag, "voided", change);
    f.remote.facts = {};
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied", change);
    assert.equal(f.sends.length, 2);
  }
});

// Unknown facts would stand in a new plan, and the approval of the old one would be void for nothing.
test("a proposal that can't read the host just now changes nothing", async () => {
  const f = fixture();
  await f.ready();
  const before = structuredClone(f.store.op);
  const { liveFacts } = f.host;
  const late = { code: "host_unreadable", nonRetryable: true };
  for (const fact of ["repo_visibility", "audience", "integrations", "triggers_executor", "ref_state", "pr_state"]) {
    Object.assign(f.remote.facts, { [fact]: unknown });
    await assert.rejects(f.propose(), late, fact);
    f.remote.facts = {};
  }
  f.host.liveFacts = () => Promise.reject(new Error("lost"));
  await assert.rejects(f.propose(), late);
  f.host.liveFacts = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
  await assert.rejects(f.propose(), late);
  f.host.liveFacts = liveFacts;
  assert.deepEqual(f.store.op, before);
  assert.equal(f.store.grant?.state.tag, "approved");
  await f.propose();
  await f.send("push");
});

// The owner approved with these facts unknown. As long as that stays so, nothing has changed.
test("a fact that was unknown at the approval doesn't hold the step back", async () => {
  const f = fixture();
  f.remote.facts.audience = { status: "unknown", reason: "app_installations_unenumerable" };
  await f.ready();
  await f.send("push");
  f.remote.facts.audience = unknown;
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "proposed");
});

// Something can go wrong or register between the final check and the write. Most refusals still have to be final.
test("a refused merge keeps its approval only if the checks or a failed read explain it", async () => {
  const pending = { checks_on_head: checksOf({ overall: "pending" }) };
  const failed = { checks_on_head: checksOf({ overall: "failed" }) };
  const moved = { ref_state: { status: "known", state: "present", sha: old } } as const;
  const gone = { base_ref: { status: "known", state: "present", sha: old } } as const;
  for (const [reason, after, expected] of [
    ["host_refused_merge", pending, undefined],
    [
      "host_refused_merge",
      { checks_on_head: checksOf({ overall: "none", awaited: "ci_never_started" }) },
      "ci_never_started",
    ],
    ["host_refused_merge", { checks_on_head: unknown }, "host_unreadable"],
    ["host_refused_merge", {}, "denied"],
    ["host_refused_merge", failed, "ci_failed"],
    ["host_refused_merge", { ...failed, ...moved }, "denied"],
    ["host_refused_merge", { ...pending, ...moved }, "denied"],
    ["ci_not_green_on_head", pending, undefined],
    ["ci_not_green_on_head", {}, undefined],
    ["ci_not_green_on_head", failed, "ci_failed"],
    ["ci_not_green_on_head", { ...failed, ...moved }, "approval_outdated"],
    ["ci_changed", {}, undefined],
    ["host_unreadable", {}, "host_unreadable"],
    ["host_unreadable", moved, "approval_outdated"],
    ["host_unreadable", gone, "base_moved"],
    ["host_refused_merge", { ...failed, ...gone }, "base_moved"],
    ["host_unreadable", { ...moved, checks_on_head: unknown }, "approval_outdated"],
    ["head_sha_moved", pending, "approval_outdated"],
    ["pr_not_open", {}, "approval_outdated"],
    ["pr_representation_changed", {}, "approval_outdated"],
    ["github_refused_write", pending, "denied"],
    ["conflict", pending, "denied"],
  ] as const) {
    const f = await atMerge();
    const { mergePr } = f.host;
    f.host.mergePr = async () => {
      Object.assign(f.remote.facts, after);
      return reason === "conflict"
        ? { ok: false, error: { kind: reason, resource: "merge", reason: "changed" } }
        : { ok: false, error: { kind: "precondition_failed", reason, expected: "a", actual: "b" } };
    };
    const request = f.request("merge");
    const answer = await f.dispatch(request);
    const again = !["denied", "approval_outdated", "base_moved"].includes(expected ?? "");
    assert.equal(answer.receiptState, again ? "proposed" : "denied", reason);
    // A denial without a reason is the code host's own.
    assert.equal(answer.recoveryRef, expected === "denied" ? undefined : expected, reason);
    assert.deepEqual(await f.dispatch(request), answer);
    assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
    if (expected === "base_moved") assert.equal(f.store.grant?.state.tag, "voided");
    f.host.mergePr = mergePr;
    f.remote.facts = {};
    if (again) await f.send("merge");
    else assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied");
    assert.equal(f.sends.length, again ? 3 : 2);
  }
});

// Each refused call costs one of the step's attempts, so refusals can't go on without end.
test("a merge refused too often goes to the owner", async () => {
  const f = await atMerge();
  f.host.mergePr = async () => {
    f.remote.facts.checks_on_head = checksOf({ overall: "pending" });
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "a", actual: "b" },
    };
  };
  const answers: string[] = [];
  for (let i = 0; i < 3; i++) {
    delete f.remote.facts.checks_on_head;
    answers.push((await f.dispatch(f.request("merge"))).receiptState);
  }
  assert.deepEqual(answers, ["proposed", "proposed", "denied"]);
});

// Even a final red cannot send the change back once the receipt needs its owner.
test("a third host refusal exhausts dispatch even with a failed check", async () => {
  const f = await atMerge();
  f.host.mergePr = async () => {
    f.remote.ci = "failed";
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "a", actual: "b" },
    };
  };
  const ask = mergeAsker(f);
  assert.deepEqual(await ask(0, "green"), red);
  assert.deepEqual(await ask(1, "green"), red);
  assert.deepEqual(await ask(31, "green"), ["denied", "ci_dispatch_exhausted"]);
  assert.equal(f.store.op.plan.tag, "needs_owner");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
});

// The connector's own refusals come before the call. Three hiccups must not use up what was never tried.
test("an attempt that sent nothing isn't counted", async () => {
  for (const reason of ["host_unreadable", "ci_not_green_on_head", "ci_changed"]) {
    const f = await atMerge();
    const { mergePr } = f.host;
    f.host.mergePr = async () => ({
      ok: false,
      error: { kind: "precondition_failed", reason, expected: "a", actual: "b" },
    });
    for (let i = 0; i < 5; i++)
      assert.equal((await f.dispatch(f.request("merge"))).receiptState, "proposed", `${reason} ${i}`);
    f.host.mergePr = mergePr;
    await f.send("merge");
  }
});

// Only the checks of the approved head justify waiting.
test("wrong-head CI refuses merge and a moved branch or edited PR voids approval", async () => {
  for (const field of ["checksHead", "branch", "body"] as const) {
    const f = fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    if (field === "checksHead") f.remote.checksHead = old;
    if (field === "branch") f.remote.facts.ref_state = { status: "known", state: "present", sha: old };
    if (field === "body") f.remote.bodyDigest = digest("edit");
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied", field);
    assert.equal(f.store.grant?.state.tag, field === "branch" || field === "body" ? "voided" : "approved");
    assert.equal(f.sends.length, 2);
  }
});

// A refresh must not replace the target or audience already reviewed under a still-live decision.
test("refreshing planned facts leaves the old approval immutable and voids it on drift", async () => {
  const f = fixture();
  await f.ready();
  const original = structuredClone(f.store.grant?.state.scope);
  f.remote.facts.audience = { status: "unknown", reason: "missing_permission" };
  await f.propose();
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.deepEqual(f.store.grant?.state.scope, original);
  assert.equal(f.store.grant?.state.tag, "voided");
  assert.equal(f.sends.length, 0);
});

// An update can word the text anew. What the owner approved still goes out as it was, and new words need a new approval.
test("an approved item keeps its text when the wording changes, and a new proposal voids the approval", async () => {
  const f = fixture();
  f.store.keepsText = true;
  await f.ready();
  f.store.source.title = "New title";
  f.store.source.body = "New body";
  await f.send("push");
  await f.send("pr");
  const [, opened] = f.sends;
  assert.ok(opened && "title" in opened);
  assert.deepEqual([opened.title, opened.body], ["Title", "Rendered Body"]);

  const again = fixture();
  again.store.keepsText = true;
  await again.ready();
  again.store.source.title = "New title";
  await again.propose();
  assert.equal(again.store.op.source.title, "New title");
  assert.equal((await again.dispatch(again.request())).receiptState, "denied");
  assert.equal(again.store.grant?.state.tag, "voided");
  assert.equal(again.sends.length, 0);
});

// A different approval must not finish an operation already started under its predecessor.
test("the PR cannot switch approvals after the push", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const grant = f.store.approve();
  grant.state.scope.approvalId = "replacement";
  const request = f.request("pr");
  assert.ok(request.approval);
  request.approval.approvalId = "replacement";
  assert.equal((await f.dispatch(request)).receiptState, "denied");
  assert.equal(f.store.op.attempts.at(-1)?.reason, "scope_mismatch");
  assert.equal(f.sends.length, 1);
});

// Pushing also changes the existing PR head, so a stale PR must stop even that first write.
test("a second pass refuses a changed open PR before pushing", async () => {
  const f = fixture(true);
  await f.ready();
  f.remote.bodyDigest = digest("edited");
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.store.grant?.state.tag, "voided");
  assert.equal(f.sends.length, 0);
});

// Matching the target and bytes alone would allow an approval with a different audience.
test("a valid digest for a different audience cannot substitute for the planned step", async () => {
  const f = fixture();
  await f.ready();
  const grant = f.store.approve();
  const { scopeDigest, ...scope } = grant.state.scope;
  const entry = scope.steps[0];
  assert.ok(entry);
  const { stepScopeDigest: prior, ...fields } = entry;
  fields.audience = digest("other audience");
  scope.steps[0] = { ...fields, stepScopeDigest: stepScopeDigest(fields) };
  grant.state = { tag: "approved", scope: { ...scope, scopeDigest: approvalScopeDigest(scope) } };
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.store.op.attempts.at(-1)?.reason, "scope_mismatch");
  assert.equal(f.sends.length, 0);
});

// A connector can serve multiple projects, so its allowlist alone cannot prove containment.
test("unknown project membership raises reach to outside", async () => {
  const f = fixture();
  f.store.source.destination = "unknown";
  await f.propose();
  assert.ok(f.store.op.steps.every((s) => s.destination.reach === "outside"));
});

for (const step of ["push", "pr", "merge"]) {
  test(`a joined ${step} distinguishes the previous pull request base from another target`, async () => {
    for (const prBase of [base, old, head]) {
      const f = fixture(true);
      f.store.source.previousBaseSha = old;
      await f.ready();
      if (step !== "push") await f.send("push");
      if (step === "merge") await f.send("pr");
      f.remote.prBase = prBase;
      const before = f.sends.length;
      const answer = await f.dispatch(f.request(step));
      const expected = prBase === head ? "denied" : prBase === old && step !== "push" ? "proposed" : "observed";
      assert.equal(answer.receiptState, expected);
      assert.equal(f.sends.length, before + Number(expected === "observed"));
      if (expected === "proposed") {
        assert.equal(answer.recoveryRef, "host_unreadable");
        f.remote.prBase = base;
        await f.send(step);
      }
    }
  });
}

async function movedAfterPush(earlierAttempt = false) {
  const f = fixture();
  await f.ready();
  if (earlierAttempt) {
    const push = f.host.pushBranch;
    f.host.pushBranch = async () => {
      throw new Error("lost");
    };
    assert.equal((await f.dispatch(f.request())).receiptState, "uncertain");
    const show = f.hide();
    f.time.value += 5 * 60_000;
    assert.partialDeepStrictEqual(await f.probe("push", "reconciling"), { variant: "absent", authoritative: true });
    show();
    f.host.pushBranch = push;
  }
  await f.send("push");
  await f.send("pr");
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  const denial = f.request("merge");
  assert.equal((await f.dispatch(denial)).recoveryRef, "base_moved");
  const { projectId, itemId, traversalId } = denial.scope;
  assert.ok(itemId && traversalId && denial.approval);
  const input = {
    projectId,
    itemId,
    traversalId,
    stageId: "ship",
    number: 1,
    requestId: "join",
    pushed: { operationId: denial.operationId, approvalId: denial.approval.approvalId },
  };
  return { ...f, input };
}

test("a verified retry cannot rule out a late arrival of an earlier push", async () => {
  const f = await movedAfterPush(true);
  assert.equal(await closeForJoin(f.deps, f.input), null);
  assert.equal(f.store.op.resolution, undefined);
});

test("a lost join answer reuses the closed operation's proof and its old approval sends nothing", async () => {
  const f = await movedAfterPush();
  const close = () => closeForJoin(f.deps, f.input);
  const read = f.host.liveFacts;
  f.host.liveFacts = async () => {
    throw new Error("offline");
  };
  await assert.rejects(close(), { name: "Error", message: "Cannot verify the pushed change" });
  assert.equal(f.store.op.resolution, undefined);
  f.host.liveFacts = read;
  const proof = await close();
  assert.deepEqual(proof, {
    headRevision: head,
    baseSha: base,
    prNumber: 7,
    representationDigest: f.remote.bodyDigest,
  });
  assert.equal(f.store.op.plan.tag, "abandoned");
  assert.equal(f.store.grant?.state.tag, "voided");
  f.host.liveFacts = async () => {
    throw new Error("offline again");
  };
  assert.deepEqual(await close(), proof);
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied");
  assert.equal(f.sends.length, 2);
});

test("a join refuses another traversal or approval and a changed, draft, closed or merged pull request", async () => {
  const f = await movedAfterPush();
  const { input, deps } = f;
  assert.equal(await closeForJoin(deps, { ...input, traversalId: "another" }), null);
  assert.equal(await closeForJoin(deps, { ...input, pushed: { ...input.pushed, approvalId: "another" } }), null);
  const read = f.host.liveFacts;
  for (const change of [
    { draft: true },
    { state: "closed" },
    { merged: true },
    { representationDigest: digest("edited") },
  ] as const) {
    f.host.liveFacts = async (target) => {
      const result = await read(target);
      assert.ok(result.ok && result.value.pr_state.status === "known");
      const pr = { ...result.value.pr_state.pr, ...change };
      return { ok: true, value: { ...result.value, pr_state: { status: "known", pr } } };
    };
    assert.equal(await closeForJoin(deps, input), null);
    assert.equal(f.store.op.resolution, undefined);
    assert.equal(f.store.op.plan.tag, "in_progress");
  }
});

/** A merge after its publication is the only step of its operation. */
async function mergeAlone() {
  const f = fixture(true);
  const merge = f.proposal.steps.pop();
  assert.ok(merge);
  f.proposal.steps = [{ ...merge, dependsOn: [] }];
  f.store.source.expectedOldRevision = f.remote.ref = head;
  await f.ready();
  return f;
}

async function atQueue(alone = false, repairsTarget?: true) {
  const f = await (alone ? mergeAlone() : atMerge(undefined, repairsTarget));
  const calls: string[] = [];
  const enqueuedAt = new Date(f.time.value).toISOString();
  const entry = {
    id: "entry",
    state: "queued",
    position: 1,
    enqueuedAt,
    headSha: head,
    groupBaseSha: null,
    groupHeadSha: null,
  } as const;
  const facts = { headSha: head, baseRef: "main", observedAtMs: f.time.value };
  const removed = (reason: string, groupHeadSha: string | null = null): QueueStatus => ({
    ...facts,
    status: "removed",
    reason,
    removedAt: enqueuedAt,
    groupHeadSha,
  });
  // A removal left by an earlier operation must not rule this one out.
  let current = removed("manual");
  f.host.mergeRule = async (_, branch) => {
    calls.push(branch);
    const strictQueue = { requiresMergeQueue: true, requiresUpToDate: true };
    return { ok: true, value: strictQueue };
  };
  f.host.readQueue = async () => ({ ok: true, value: current });
  f.host.enqueuePr = async ({ expectedHeadSha }) => {
    calls.push(expectedHeadSha);
    current = { ...facts, status: "waiting", entry };
    return { ok: true, value: entry };
  };
  f.host.dequeuePr = async ({ entryId }) => {
    calls.push(entryId);
    current = removed("manual");
    return { ok: true, value: current };
  };
  const ask = () => f.dispatch(f.request("merge"));
  return {
    ...f,
    ask,
    calls,
    remove(reason: string, tested?: string) {
      current = removed(reason, tested);
    },
  };
}

test("a clash on the advanced target goes to the join before the approved head is queued", async () => {
  const f = await atQueue(true);
  f.remote.prBase = old;
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  f.host.prStatus = async () => ({ ok: true, value: { state: "open", headSha: head, mergeability: "conflict" } });
  assert.partialDeepStrictEqual(await f.ask(), { receiptState: "denied", recoveryRef: "base_moved" });
  assert.deepEqual(f.calls, ["main"]);
});

// Why: the group can include a change that landed after approval. Its real parent must reach the gate.
test("a queued merge waits behind another change and proves its real first parent", async () => {
  const f = await atQueue();
  f.remote.prBase = old;
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  f.remote.facts.headIncludesBase = { status: "unknown", reason: "ancestry_unverified" };
  f.remote.ci = "pending";
  assert.equal((await f.ask()).receiptState, "proposed");
  assert.deepEqual(f.calls, ["main"]);
  assert.equal(readShipment(f.store.op).mergeTried, false, "it only waited for the checks");
  f.remote.ci = "green";
  for (let i = 0; i < 4; i++)
    assert.partialDeepStrictEqual(await f.ask(), { receiptState: "proposed", recoveryRef: "in_merge_queue" });
  assert.deepEqual(f.calls, ["main", head]);
  assert.equal(f.sends.length, 2);
  // The queue can merge at any time now, and no proof says so yet.
  assert.partialDeepStrictEqual(readShipment(f.store.op), { mergeTried: true, completion: null });
  const { liveFacts, probeMerge } = f.host;
  f.host.liveFacts = async (target) => {
    const read = await liveFacts(target);
    assert.ok(read.ok && read.value.pr_state.status === "known");
    const pr = { ...read.value.pr_state.pr, state: "closed", merged: true } as const;
    return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
  };
  f.host.probeMerge = async (input) => {
    assert.equal(input.expectedBaseSha, undefined);
    const proof = await probeMerge(input);
    assert.ok(
      proof.ok && proof.result.variant === "present_matching" && proof.result.evidence.probe === "pr_merged_at_sha",
    );
    return { ok: true, result: { ...proof.result, evidence: { ...proof.result.evidence, firstParentSha: old } } };
  };
  assert.equal((await f.ask()).receiptState, "uncertain");
  const proof = await f.probe("merge", "reconciling");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  await f.api["effect.reconcile.v1"]({
    operationId: f.store.op.operationId,
    stepId: "merge",
    scope: f.proposal.scope,
    variant: "probe",
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 1,
  });
  assert.partialDeepStrictEqual(readShipment(f.store.op).completion, {
    mergedRevision: merged,
    firstParent: old,
    queued: true,
  });
});

// Why: the queue still holds the change then, so a merge that comes later is the factory's own.
test("a merge stays the factory's own when the worker dies before it stores that the queue took it", async () => {
  const f = await atQueue();
  const { enqueuePr } = f.host;
  f.host.enqueuePr = async (input) => {
    f.store.failCommit = true;
    return enqueuePr(input);
  };
  await assert.rejects(f.ask(), /commit_failed/);
  f.time.value += 5 * 60_000;
  // It isn't merged yet, so the probe proves its absence and the step can be sent again.
  f.hide();
  await f.probe("merge", "reconciling");
  assert.equal(f.store.op.plan.steps.find((s) => s.stepKey === "merge")?.receipt.tag, "proposed");
  assert.equal(f.store.op.queued, undefined);
  assert.equal(readShipment(f.store.op).mergeTried, true);
});

// Why: only a conflict calls for a join. An owner removing the change must be obeyed, and a failure that names no tested
// commit has nothing to show the writer.
for (const reason of ["failed_checks", "merge_conflict", "manual"]) {
  test(`a queued merge removed for ${reason} stops`, async () => {
    const f = await atQueue();
    await f.ask();
    f.remove(reason);
    const answer = await f.ask();
    assert.equal(answer.receiptState, "denied");
    assert.equal(answer.recoveryRef, reason === "merge_conflict" ? "base_moved" : undefined);
    assert.equal(f.store.grant?.state.tag, reason === "merge_conflict" ? "voided" : "approved");
    assert.deepEqual(f.calls, ["main", head]);
    const { projectId, itemId, traversalId } = f.proposal.scope;
    assert.ok(itemId && traversalId);
    if (reason === "merge_conflict")
      assert.ok(
        await closeForJoin(f.deps, {
          projectId,
          itemId,
          traversalId,
          stageId: "ship",
          number: 1,
          requestId: "join",
          pushed: { operationId: answer.operationId, approvalId: "approval" },
        }),
      );
  });
}

// Why: only the queue tested the change on the newest target. Its writer has to hear what failed there, or the change is
// joined and queued again and again.
for (const alone of [true, false]) {
  test(`a check that failed in the queue goes back to the writer${alone ? " of a merge alone" : ""}`, async () => {
    const f = await atQueue(alone);
    await f.ask();
    f.remove("failed_checks", merged);
    const group = (overall: ChecksSummary["overall"]): ChecksSummary => ({
      ...redTarget.value,
      headSha: merged,
      overall,
    });
    let read: CodeHostResult<ChecksSummary> = {
      ok: false,
      error: { kind: "ambiguous", operation: "read", reason: "down" },
    };
    f.host.getChecks = async (_, sha) => {
      assert.equal(sha, merged);
      return read;
    };
    assert.partialDeepStrictEqual(await f.ask(), { receiptState: "proposed", recoveryRef: "host_unreadable" });
    read = { ok: true, value: group("pending") };
    const running = await f.ask();
    assert.deepEqual([running.receiptState, running.recoveryRef], ["proposed", undefined]);
    const checks = { ...group("failed"), awaited: "ci_failed:test" };
    read = { ok: true, value: checks };
    const request = f.request("merge");
    // The queue's result is final. Nobody runs it again, so there is no wait.
    assert.partialDeepStrictEqual(await f.dispatch(request), { receiptState: "denied", recoveryRef: "ci_failed:test" });
    const key = proofRequest(request.operationId, request.dispatchAttemptId);
    const { op } = f.store;
    assert.partialDeepStrictEqual(readFailedMerge(op, key), { headRevision: head, baseRevision: base, checks });
    assert.equal(readFailedMerge({ ...op, queued: undefined }, key), null);
    assert.deepEqual(f.calls, ["main", head]);
  });
}

// Why: a corrected change must not be sent back for the failure that it corrected.
test("an earlier failure in the queue isn't the next change's when its place there is unclear", async () => {
  for (const added of [false, true]) {
    const f = await atQueue();
    f.remove("failed_checks", merged);
    const { enqueuePr } = f.host;
    f.host.enqueuePr = async (input) => {
      f.host.enqueuePr = enqueuePr;
      if (added) await enqueuePr(input);
      throw new Error("lost");
    };
    assert.equal((await f.ask()).recoveryRef, "host_unreadable");
    assert.equal((await f.ask()).recoveryRef, "in_merge_queue");
    // It is added once either way.
    assert.deepEqual(f.calls, ["main", head]);
    f.remove("merge_conflict");
    assert.equal((await f.ask()).recoveryRef, "base_moved");
  }
});

test("a change that the queue removed for a failure that nobody finds is refused", async () => {
  const f = await atQueue();
  await f.ask();
  f.remove("failed_checks", merged);
  f.host.getChecks = async () => ({ ok: true, value: { headSha: merged, overall: "green", entries: [] } });
  const { receiptState, recoveryRef } = await f.ask();
  assert.deepEqual([receiptState, recoveryRef], ["denied", undefined]);
});

// Why: the host can merge on its own until it confirms removal. A failed cleanup must retry.
test("a queued merge leaves the queue when its approval is gone", async () => {
  const f = await atQueue();
  await f.ask();
  const grant = f.store.grant;
  assert.ok(grant);
  grant.state = { tag: "voided", cause: "revoked", scope: grant.state.scope };
  const request = f.request("merge");
  const remove = f.host.dequeuePr;
  f.host.dequeuePr = async () => {
    throw new Error("offline");
  };
  await assert.rejects(f.dispatch(request));
  f.host.dequeuePr = remove;
  assert.equal((await f.dispatch(request)).receiptState, "denied");
  assert.deepEqual(f.calls, ["main", head, "entry"]);
});

// Why: an open operation keeps every other ticket of the project from its delivery. The stage joins without closing it.
for (const removed of [true, false]) {
  test(`a merge alone that ${removed ? "clashed" : "turned red"} in the queue closes its operation for the join`, async () => {
    const f = await atQueue(true);
    await f.ask();
    assert.equal(f.store.op.plan.tag, "in_progress");
    if (removed) f.remove("merge_conflict");
    else {
      f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
      f.remote.baseChecks = redTarget;
      await mergeAsker(f)(0, "failed");
      f.time.value += minutes(5);
    }
    assert.partialDeepStrictEqual(await f.ask(), { receiptState: "denied", recoveryRef: "base_moved" });
    assert.equal(f.store.op.plan.tag, "refused");
    assert.equal(f.calls.includes("entry"), !removed);
  });
}

test("the sweep of an ended item removes a merge alone from the queue", async () => {
  const f = await atQueue(true);
  await f.ask();
  assert.equal(await sweep(f), "pending");
  assert.deepEqual(f.calls, ["main", head, "entry"]);
  assert.equal(await sweep(f), "settled");
});

const sweep = (f: Awaited<ReturnType<typeof atQueue>>) =>
  recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId);

// Why: an enqueue can succeed before the reply is lost, and the host merges on its own. When the item ends first, by
// a cancel, a withdrawal or the time limit, only the sweep can still take the change out.
test("a queued merge survives a lost answer, and the sweep of an ended item removes it", async () => {
  const f = await atQueue();
  const put = f.host.enqueuePr;
  f.host.enqueuePr = async (input) => {
    await put(input);
    throw new Error("lost");
  };
  assert.equal((await f.ask()).recoveryRef, "in_merge_queue");
  assert.equal((await f.ask()).recoveryRef, "in_merge_queue");
  assert.deepEqual(f.calls, ["main", head]);
  assert.equal(await sweep(f), "pending");
  assert.deepEqual(f.calls, ["main", head, "entry"]);
  assert.equal(await sweep(f), "settled");
  // A repeated sweep must keep the same answer after the place has been given back.
  assert.equal(await sweep(f), "settled");
});

// Why: a worker that stops leaves an unclear dispatch. The probe then proves only that nothing was merged yet, and the
// change still waits in the queue.
test("the sweep removes a queued merge also after an unclear dispatch was probed", async () => {
  const f = await atQueue();
  await f.ask();
  const { readQueue } = f.host;
  f.host.readQueue = async (target) => {
    f.store.failCommit = true;
    return readQueue(target);
  };
  const request = f.request("merge");
  await assert.rejects(f.dispatch(request));
  f.host.readQueue = readQueue;
  assert.equal((await f.dispatch(request)).receiptState, "uncertain");
  f.time.value += 3_600_000;
  await f.probe("merge", "reconciling");
  assert.equal(await sweep(f), "pending");
  assert.ok(f.calls.includes("entry"));
});

// Why: a broken target makes every change on it red. Once it is repaired, only a join shows whether the change is good.
test("a red change is joined with a moved target before it goes into a queue", async () => {
  for (const repairsTarget of [undefined, true] as const) {
    const f = await atQueue(false, repairsTarget);
    const ask = mergeAsker(f);
    f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    f.remote.baseChecks = redTarget;
    assert.deepEqual(await ask(0, "failed"), red);
    assert.deepEqual(await ask(5, "failed"), ["denied", "base_moved"]);
    assert.deepEqual(f.calls, ["main"]);
  }
});

// Why: on a busy target the change would be joined again and again, and its writer would never hear of the failure.
test("a check that only the change broke goes back to its writer, although the queue's target has moved", async () => {
  const f = await atQueue();
  const ask = mergeAsker(f);
  f.remote.prBase = old;
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  f.remote.facts.headIncludesBase = { status: "unknown", reason: "ancestry_unverified" };
  assert.deepEqual(await ask(0, "failed"), red);
  // A person can still run the check again, whatever happens on the target.
  assert.deepEqual(await ask(4, "failed"), red);
  // The old target's own run decides whose fault it is, so it is waited for.
  const { baseChecks } = f.remote;
  f.remote.baseChecks = { ok: true, value: { headSha: base, overall: "pending", entries: [] } };
  assert.deepEqual(await ask(5, "failed"), ["proposed", undefined]);
  f.remote.baseChecks = baseChecks;
  assert.deepEqual(await ask(6, "failed"), redForGood);
  const { op } = f.store;
  const last = op.attempts.at(-1)?.request;
  assert.ok(last);
  const key = proofRequest(op.operationId, last.dispatchAttemptId);
  assert.partialDeepStrictEqual(readFailedMerge(op, key), { baseRevision: base, checks: { overall: "failed" } });
  assert.equal(readFailedMerge({ ...op, viaQueue: false }, key), null, "a direct merge needs the approved target");
});

// Why: a rule that can't be read just now must not send a direct merge that a queue refuses for good.
test("without a required queue CI still leads to one direct merge", async () => {
  const f = await atMerge();
  let reads = 0;
  f.host.mergeRule = async () => {
    const requiresMergeQueue = reads++ === 0 && ({ status: "unknown", reason: "upstream_error" } as const);
    return { ok: true, value: { requiresMergeQueue } };
  };
  const ask = () => f.dispatch(f.request("merge"));
  assert.partialDeepStrictEqual(await ask(), { receiptState: "proposed", recoveryRef: "host_unreadable" });
  f.remote.ci = "pending";
  assert.equal((await ask()).receiptState, "proposed");
  f.remote.ci = "green";
  await f.send("merge");
  assert.equal(reads, 2);
  assert.partialDeepStrictEqual(f.sends[2], { expectedBaseSha: base, expectedHeadSha: head });
});
