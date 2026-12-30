import { describe, expect, it } from "bun:test";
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

async function voidApproval(f: ReturnType<typeof fixture>) {
  await f.store.transaction(f.store.op.operationId, async (tx) => {
    const grant = await tx.lockApproval("approval");
    if (!grant) expect.unreachable();
    if (grant.rows.at(-1)?.state !== "reserved") expect.unreachable();
    grant.state = { tag: "voided", cause: "item_cancelled", scope: grant.state.scope };
  });
}

describe("protocol", () => {
  // A committed PR can return a rate limit and must never be opened twice.
  it("a rate limit keeps the invocation reserved until a matching observation", async () => {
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
    if (f.sends.length !== 2) expect.unreachable();
    if (answer.receiptState !== "uncertain") expect.unreachable();
    if (f.store.grant?.rows.at(-1)?.state !== "reserved") expect.unreachable();
    const proof = await f.probe("pr");
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    if (f.store.grant?.rows.at(-1)?.state !== "consumed") expect.unreachable();
    expect(await f.dispatch(request)).toStrictEqual(answer);
    await f.send("merge");
  });

  it("a visibility change leaves the same outside repository and approved text", async () => {
    const f = fixture();
    await f.ready();
    const original = f.store.op.bindingDigest;
    f.remote.facts.repo_visibility = {
      status: "known",
      visibility: "public",
      ownerType: "Organization",
      defaultBranch: "main",
    };
    await f.propose();
    if (f.store.op.bindingDigest !== original) expect.unreachable();
    await f.send("push");
    await f.send("pr");
    await f.send("merge");
  });

  // The gate reviews steps in the order they can run, even for an unordered proposal.
  it("stored proposal and scope facts follow dependency order on first plan and replay", async () => {
    const f = fixture();
    f.proposal.steps.reverse();
    await f.propose();
    await f.propose();
    const keys = f.store.op.plan.steps.map((s) => s.stepKey);
    expect(f.store.op.steps.map((s) => s.facts.stepId)).toStrictEqual(keys);
    expect(f.store.op.proposal.steps.map((s) => s.stepId)).toStrictEqual(keys);
    f.store.approve();
    await f.send("push");
  });

  // Returning a use after refusal must leave evidence and cannot authorize an automatic retry.
  it("a new attempt under a refused approval cannot replace a released row", async () => {
    const f = fixture();
    await f.ready();
    const push = f.host.pushBranch;
    f.host.pushBranch = async () => ({
      ok: false,
      error: { kind: "precondition_failed", expected: head, actual: old },
    });
    await f.dispatch(f.request());
    f.host.pushBranch = push;
    // A release persists the domain receipt for a write known to have had no effect.
    expect(f.store.op.plan.steps[0]?.receipt).toMatchObject({ tag: "proposed", applied: "not_applied" });
    const reads = f.reads.length;
    const again = await f.dispatch(f.request());
    if (f.reads.length !== reads) expect.unreachable();
    expect(f.store.grant?.rows.map((r) => r.state)).toStrictEqual(["released"]);
    if (again.receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });

  it("a permission denial is replayed as a host refusal", async () => {
    const f = await beforeMerge();
    let calls = 0;
    f.host.mergePr = async () => {
      calls++;
      return { ok: false, error: { kind: "permission_denied", reason: "protected" } };
    };
    const req = f.request("merge");
    const answer = await f.dispatch(req);
    if (answer.receiptState !== "denied") expect.unreachable();
    if (answer.recoveryRef !== "operation_refused:permission_denied") expect.unreachable();
    if (f.store.op.attempts.at(-1)?.reason !== "permission_denied") expect.unreachable();
    expect(await f.dispatch(req)).toStrictEqual(answer);
    if (calls !== 1) expect.unreachable();
  });

  // Cancellation that takes the lock after reservation still has a chance to stop the write.
  it("void before the last approval read prevents merge", async () => {
    const f = await beforeMerge();
    f.store.afterCommit = () => voidApproval(f);
    const req = f.request("merge");
    const answer = await f.dispatch(req);
    if (f.sends.length !== 2) expect.unreachable();
    if (answer.receiptState !== "denied") expect.unreachable();
    if (f.store.grant?.rows.at(-1)?.state !== "released") expect.unreachable();
    expect(await f.dispatch(req)).toStrictEqual(answer);
  });

  // Withdrawal cannot erase the evidence for a request already in flight.
  it("a void after the merge was submitted still permits proof and consumption", async () => {
    const f = await beforeMerge();
    const merge = f.host.mergePr;
    f.host.mergePr = async (input) => {
      const merged = await merge(input);
      if (f.sends.length !== 3) expect.unreachable();
      await voidApproval(f);
      return merged;
    };
    await f.send("merge");
    if (f.store.grant?.state.tag !== "voided") expect.unreachable();
    if (f.store.grant?.rows.at(-1)?.state !== "consumed") expect.unreachable();
    if (f.store.op.plan.tag !== "complete") expect.unreachable();
  });

  // An inconclusive reply can disappear before the workflow advances its own counter.
  it("lost probe replies leave matching evidence reusable independently of counters", async () => {
    const f = fixture();
    await f.ready();
    await f.dispatch(f.request());
    f.remote.target = "wrong";
    await f.probe();
    await f.probe("push", "reconciling");
    f.remote.target = "refs/heads/factory/item";
    const proof = await f.probe("push", "reconciling");
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    expect(await f.probe("push", "reconciling")).toStrictEqual(proof);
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
    if (answer.receiptState !== "verified") expect.unreachable();
    expect(await reconcile({ ...settle, reconcileAttempt: 3 })).toStrictEqual(answer);
  });

  // A lasting error must reach the worker as a final failure with its diagnostic intact.
  it("invalid broker calls terminate activity retries", async () => {
    const f = fixture();
    await f.ready();
    const req = f.request();
    const rejects = (call: Promise<unknown>, reason: string) =>
      expect(call).rejects.toThrow(
        expect.toSatisfy(
          (error) =>
            error instanceof ActivityContractError &&
            error.nonRetryable &&
            error.code === "invalid_request" &&
            error.details.includes(reason),
        ),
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
  it("red CI supersedes the operation and cannot turn into a merge on replay", async () => {
    const f = await beforeMerge();
    f.remote.ci = "failed";
    f.host.rerunFailed = async () => "running";
    expect(await f.dispatch(f.request("merge"))).toMatchObject({
      receiptState: "proposed",
      recoveryRef: "ci_failed:test",
    });
    f.host.rerunFailed = async () => "not";
    const req = f.request("merge");
    const answer = await f.dispatch(req);
    if (answer.receiptState !== "denied") expect.unreachable();
    if (f.store.op.plan.tag !== "superseded_by_route") expect.unreachable();
    expect(f.store.op.plan.partial.applied).toStrictEqual(["push", "pr"]);
    f.remote.ci = "green";
    expect(await f.dispatch(req)).toStrictEqual(answer);
    if (f.sends.length !== 2) expect.unreachable();
  });

  // A host error outside the definite refusal list gives no permission to send again.
  it("unlisted errors retain the use even after the response is lost", async () => {
    const f = fixture();
    await f.ready();
    const push = f.host.pushBranch;
    f.host.pushBranch = async (input) => {
      await push(input);
      return { ok: false, error: { kind: "webhook_invalid", reason: "unexpected host response" } };
    };
    const request = f.request();
    await f.dispatch(request);
    if ((await f.dispatch(request)).receiptState !== "uncertain") expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "reserved") expect.unreachable();
    const proof = await f.probe();
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    expect<unknown>(f.store.grant?.rows[0]?.state).toBe("consumed");
    if (f.sends.length !== 1) expect.unreachable();
  });

  // The database keeps one row for each step of an approval, so a second attempt must take the released one again.
  it("a step takes its released use again", async () => {
    const f = fixture();
    await f.ready();
    const req = f.request();
    if (!(req.approval && f.store.grant)) expect.unreachable();
    f.store.grant.rows.push({ ...req.approval, state: "released" });
    if ((await f.dispatch(req)).receiptState !== "observed") expect.unreachable();
    expect(f.store.grant?.rows.map((r) => r.state)).toStrictEqual(["consumed"]);
  });

  // A final access denial must hold even if a later request would pass the access check.
  it("a fresh attempt cannot revive a step denied under the same approval", async () => {
    const f = fixture();
    await f.ready();
    f.store.access.access = "acl_deny";
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    f.store.access.access = "allow";
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });
});
