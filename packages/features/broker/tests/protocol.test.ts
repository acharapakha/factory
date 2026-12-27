import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { fixture, head, old } from "./fakes.ts";

async function beforeMerge() {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  return f;
}

// A committed PR can return a rate limit and must never be opened twice.
test("a rate limit keeps the invocation reserved until a matching observation", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const open = f.host.openPr;
  f.host.openPr = async (input) => {
    await open(input);
    return { ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } };
  };
  const request = f.request("pr");
  const answer = await f.dispatch(request);
  await f.dispatch(f.request("pr"));
  assert.equal(f.sends.length, 2);
  assert.equal(answer.receiptState, "uncertain");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "reserved");
  const proof = await f.probe("pr");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "consumed");
  assert.deepEqual(await f.dispatch(request), answer);
  await f.send("merge");
});

// The pull request trigger may be unknowable until the branch exists.
test("a narrower reach after push retains approval for the same audience", async () => {
  const f = fixture();
  f.remote.facts.triggers_executor = { status: "unknown", reason: "unverified_404" };
  await f.ready();
  assert.equal(f.store.op.steps[1]?.destination.reach, "project_active");
  await f.send("push");
  delete f.remote.facts.triggers_executor;
  await f.send("pr");
  assert.equal(f.store.op.attempts.at(-1)?.snapshot?.destination.reach, "project_inert");
});

// A newly possible executor widens exposure even when the recipient list is unchanged.
test("widening reach voids an approval on dispatch or proposal refresh", async () => {
  for (const refresh of [false, true]) {
    const f = fixture();
    await f.ready();
    const job = {
      workflowPath: ".github/workflows/ci.yml",
      jobId: "ci",
      event: "push",
      source: "pushed" as const,
      runsOn: ["self-hosted"],
    };
    f.remote.facts.triggers_executor = { status: "known", triggeredJobs: [job] };
    if (refresh) await f.propose();
    assert.equal((await f.dispatch(f.request())).receiptState, "denied");
    assert.equal(f.store.grant?.state.tag, "voided");
    assert.equal(f.sends.length, 0);
  }
});

// The owner was shown the jobs. Another one can start although the target branch and the reach are as before, for example
// from the default branch. A read that failed just now says nothing about the jobs.
test("an approval that named the jobs falls when another one can start", async () => {
  const job = (jobId: string) => ({
    workflowPath: ".github/workflows/ci.yml",
    jobId,
    event: "push",
    source: "base" as const,
    runsOn: ["linux"],
  });
  const known = (...ids: string[]) => ({ status: "known" as const, triggeredJobs: ids.map(job) });
  for (const [now, state, approval] of [
    [known("ci", "other"), "denied", "voided"],
    [{ status: "unknown", reason: "dynamic_runs_on" }, "denied", "voided"],
    [{ status: "unknown", reason: "timeout" }, "proposed", "approved"],
    [known(), "observed", "approved"],
  ] as const) {
    const f = fixture();
    f.remote.facts.triggers_executor = known("ci");
    await f.ready();
    f.remote.facts.triggers_executor = now;
    assert.equal((await f.dispatch(f.request())).receiptState, state);
    assert.equal(f.store.grant?.state.tag, approval);
  }
});

// The gate reviews steps in the order they can run, even for an unordered proposal.
test("stored proposal and scope facts follow dependency order on first plan and replay", async () => {
  const f = fixture();
  f.proposal.steps.reverse();
  await f.propose();
  await f.propose();
  const keys = f.store.op.plan.steps.map((s) => s.stepKey);
  assert.deepEqual(
    f.store.op.steps.map((s) => s.facts.stepId),
    keys,
  );
  assert.deepEqual(
    f.store.op.proposal.steps.map((s) => s.stepId),
    keys,
  );
  f.store.approve();
  await f.send("push");
});

// Returning a use after refusal must leave evidence and cannot authorize an automatic retry.
test("a new attempt under a refused approval cannot replace a released row", async () => {
  const f = fixture();
  await f.ready();
  const push = f.host.pushBranch;
  f.host.pushBranch = async () => ({ ok: false, error: { kind: "precondition_failed", expected: head, actual: old } });
  await f.dispatch(f.request());
  f.host.pushBranch = push;
  // A release persists the domain receipt for a write known to have had no effect.
  assert.partialDeepStrictEqual(f.store.op.plan.steps[0]?.receipt, { tag: "proposed", applied: "not_applied" });
  const reads = f.reads.length;
  const again = await f.dispatch(f.request());
  assert.equal(f.reads.length, reads);
  assert.deepEqual(
    f.store.grant?.rows.map((r) => r.state),
    ["released"],
  );
  assert.equal(again.receiptState, "denied");
  assert.equal(f.sends.length, 0);
});

async function beforeThirdMerge() {
  const f = await beforeMerge();
  const { mergePr } = f.host;
  f.host.mergePr = async () => {
    f.remote.ci = "pending";
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "green", actual: "pending" },
    };
  };
  for (let i = 0; i < 2; i++) {
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "proposed");
    f.remote.ci = "green";
  }
  f.host.mergePr = mergePr;
  return f;
}

// The last call can fail for a different reason than the first two.
test("a permission denial on the third merge is replayed as a host refusal", async () => {
  const f = await beforeThirdMerge();
  let calls = 0;
  f.host.mergePr = async () => {
    calls++;
    return { ok: false, error: { kind: "permission_denied", reason: "protected" } };
  };
  const req = f.request("merge");
  const answer = await f.dispatch(req);
  assert.equal(answer.receiptState, "denied");
  assert.equal(answer.recoveryRef, undefined);
  assert.equal(f.store.op.attempts.at(-1)?.reason, "permission_denied");
  assert.deepEqual(await f.dispatch(req), answer);
  assert.equal(calls, 1);
});

// A failed read can justify another try, but cannot attribute the last refusal to checks.
test("an unreadable host after the third merge refusal leaves the cause unknown", async () => {
  const f = await beforeThirdMerge();
  f.host.mergePr = async () => {
    f.remote.facts.checks_on_head = { status: "unknown", reason: "upstream_error" };
    return {
      ok: false,
      error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "green", actual: "unknown" },
    };
  };
  const answer = await f.dispatch(f.request("merge"));
  assert.deepEqual([answer.receiptState, answer.recoveryRef], ["denied", undefined]);
  assert.equal(f.store.op.attempts.at(-1)?.reason, "precondition_failed");
});

async function voidApproval(f: ReturnType<typeof fixture>) {
  await f.store.transaction(f.store.op.operationId, async (tx) => {
    const grant = await tx.lockApproval("approval");
    assert.ok(grant);
    assert.equal(grant.rows.at(-1)?.state, "reserved");
    grant.state = { tag: "voided", cause: "item_cancelled", scope: grant.state.scope };
  });
}

// Cancellation that takes the lock after reservation still has a chance to stop the write.
test("void before the last approval read prevents merge", async () => {
  const f = await beforeMerge();
  f.store.afterCommit = () => voidApproval(f);
  const req = f.request("merge");
  const answer = await f.dispatch(req);
  assert.equal(f.sends.length, 2);
  assert.equal(answer.receiptState, "denied");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
  assert.deepEqual(await f.dispatch(req), answer);
});

// The last check comes before the call. A withdrawal that wins must leave nothing to call back.
test("a void after reservation leaves the third merge attempt unspent", async () => {
  const f = await beforeThirdMerge();
  f.store.afterCommit = () => voidApproval(f);
  const answer = await f.dispatch(f.request("merge"));
  assert.deepEqual([answer.receiptState, answer.recoveryRef], ["denied", "approval_outdated"]);
  assert.partialDeepStrictEqual(f.store.op.plan.steps.at(-1)?.receipt, { tag: "proposed", attempts: 2 });
  assert.equal(f.store.op.attempts.at(-1)?.reason, "approval_not_usable");
  assert.equal(f.sends.length, 2);
  assert.equal(f.store.grant?.rows.at(-1)?.state, "released");
});

// Withdrawal cannot erase the evidence for a request already in flight.
test("a void after the merge was submitted still permits proof and consumption", async () => {
  const f = await beforeMerge();
  const merge = f.host.mergePr;
  f.host.mergePr = async (input) => {
    const merged = await merge(input);
    assert.equal(f.sends.length, 3);
    await voidApproval(f);
    return merged;
  };
  await f.send("merge");
  assert.equal(f.store.grant?.state.tag, "voided");
  assert.equal(f.store.grant?.rows.at(-1)?.state, "consumed");
  assert.equal(f.store.op.plan.tag, "complete");
});

// An inconclusive reply can disappear before the workflow advances its own counter.
test("lost probe replies leave matching evidence reusable independently of counters", async () => {
  const f = fixture();
  await f.ready();
  await f.dispatch(f.request());
  f.remote.target = "wrong";
  await f.probe();
  await f.probe("push", "reconciling");
  f.remote.target = "refs/heads/factory/item";
  const proof = await f.probe("push", "reconciling");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  assert.deepEqual(await f.probe("push", "reconciling"), proof);
  const settle = {
    variant: "probe",
    stepId: "push",
    operationId: f.store.op.operationId,
    scope: f.proposal.scope,
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 2,
  } as const;
  const reconcile = f.api["effect.reconcile.v1"];
  const answer = await reconcile(settle);
  assert.equal(answer.receiptState, "verified");
  assert.deepEqual(await reconcile({ ...settle, reconcileAttempt: 3 }), answer);
});

// A lasting error must reach the worker as a final failure with its diagnostic intact.
test("invalid broker calls terminate activity retries", async () => {
  const f = fixture();
  await f.ready();
  const req = f.request();
  const rejects = (call: Promise<unknown>, reason: string) =>
    assert.rejects(
      call,
      (error) =>
        error instanceof ActivityContractError &&
        error.nonRetryable &&
        error.code === "invalid_request" &&
        error.details.includes(reason),
    );
  await rejects(f.probe(), "step_not_dispatched");
  await rejects(f.dispatch({ ...req, operationId: "absent" }), "unknown_operation");
  await rejects(f.dispatch({ ...req, operationKey: "foreign" }), "scope_mismatch");
  await rejects(f.dispatch(f.request("pr")), "dependencies_not_verified");
  await rejects(
    f.api["effect.reconcile.v1"]({
      variant: "probe",
      stepId: "push",
      operationId: req.operationId,
      scope: req.scope,
      probeEvidenceRef: "invented",
      reconcileAttempt: 1,
    }),
    "probe_evidence_mismatch",
  );
  for (const change of [{ inputDigest: digest("different base") }, { operationKey: "another" }])
    await rejects(f.api["effect.propose.v1"]({ ...f.proposal, ...change }), "idempotency_conflict");
  await f.dispatch(req);
  await rejects(f.dispatch({ ...req, stepId: "pr" }), "idempotency_conflict");
  await rejects(f.propose(), "operation_already_started");
});

// Red CI that is no longer waited for leaves the exact partial operation for gate diagnosis, including on replay.
test("red CI supersedes the operation and cannot turn into a merge on replay", async () => {
  const f = await beforeMerge();
  f.remote.ci = "failed";
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "proposed");
  f.time.value += 30 * 60_000;
  const req = f.request("merge");
  const answer = await f.dispatch(req);
  assert.equal(answer.receiptState, "denied");
  assert.equal(f.store.op.plan.tag, "superseded_by_route");
  assert.deepEqual(f.store.op.plan.partial.applied, ["push", "pr"]);
  f.remote.ci = "green";
  assert.deepEqual(await f.dispatch(req), answer);
  assert.equal(f.sends.length, 2);
});

// A host error outside the definite refusal list gives no permission to send again.
test("unlisted errors retain the use even after the response is lost", async () => {
  const f = fixture();
  await f.ready();
  const push = f.host.pushBranch;
  f.host.pushBranch = async (input) => {
    await push(input);
    return { ok: false, error: { kind: "webhook_invalid", reason: "unexpected host response" } };
  };
  const request = f.request();
  await f.dispatch(request);
  assert.equal((await f.dispatch(request)).receiptState, "uncertain");
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  const proof = await f.probe();
  assert.ok("variant" in proof && proof.variant === "present_matching");
  assert.equal(f.store.grant?.rows[0]?.state, "consumed");
  assert.equal(f.sends.length, 1);
});

// The database keeps one row for each step of an approval, so a second attempt must take the released one again.
test("a step takes its released use again", async () => {
  const f = fixture();
  await f.ready();
  const req = f.request();
  assert.ok(req.approval && f.store.grant);
  f.store.grant.rows.push({ ...req.approval, state: "released" });
  assert.equal((await f.dispatch(req)).receiptState, "observed");
  assert.deepEqual(
    f.store.grant?.rows.map((r) => r.state),
    ["consumed"],
  );
});

// A final access denial must hold even if a later request would pass the access check.
test("a fresh attempt cannot revive a step denied under the same approval", async () => {
  const f = fixture();
  await f.ready();
  f.store.access.access = "acl_deny";
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  f.store.access.access = "allow";
  assert.equal((await f.dispatch(f.request())).receiptState, "denied");
  assert.equal(f.sends.length, 0);
});
