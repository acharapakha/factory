import assert from "node:assert/strict";
import { test } from "node:test";
import { brokerActivities } from "../src/activities/index.ts";
import { fixture, head, old } from "./fakes.ts";

// An aborted reservation must never reach the host, even if a retry reuses the attempt ID.
test("a failed reservation rolls back before the connector call", async () => {
  const f = fixture();
  await f.ready();
  const request = f.request();
  f.store.failCommit = true;
  await assert.rejects(f.dispatch(request), /commit_failed/);
  assert.deepEqual(f.sends, []);
  assert.equal(f.store.grant?.rows.length, 0);
  await f.dispatch(request);
  assert.equal(f.sends.length, 1);
  assert.equal(f.store.grant?.rows[0]?.state, "consumed");
});

// A concurrent retry can arrive during the write or after its reply.
test("concurrent dispatch, duplicate attempts and changed attempts cannot write twice", async () => {
  const f = fixture();
  await f.ready();
  const writing = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const push = f.host.pushBranch;
  f.host.pushBranch = async (input) => {
    writing.resolve();
    await finish.promise;
    return push(input);
  };
  const request = f.request();
  const sent = f.dispatch(request);
  await writing.promise;
  assert.equal(f.store.op.plan.steps[0]?.receipt.tag, "dispatching");
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  assert.equal((await f.dispatch(f.request())).receiptState, "dispatching");
  assert.equal((await f.dispatch(request)).receiptState, "dispatching");
  finish.resolve();
  const answer = await sent;
  assert.equal(answer.receiptState, "observed");
  assert.deepEqual(await f.dispatch(request), answer);
  await assert.rejects(f.dispatch({ ...request, stepId: "pr" }), /idempotency_conflict/);
  assert.equal(f.sends.length, 1);
});

// Lost receipts survive process restart. Only evidence from this operation and step settles the reservation.
test("a crash after sending recovers by probe and consumes once", async () => {
  const f = fixture();
  await f.ready();
  const request = f.request();
  const push = f.host.pushBranch;
  f.host.pushBranch = async (input) => {
    const result = await push(input);
    f.store.failCommit = true;
    return result;
  };
  await assert.rejects(f.dispatch(request), /commit_failed/);
  const api = brokerActivities(f.deps);
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  assert.equal((await api["effect.dispatch.v1"](request)).receiptState, "dispatching");
  const { operationId, stepId, scope } = request;
  const proof = await api["effect.probe.v1"]({ operationId, stepId, scope, from: "reconciling" });
  assert.ok("variant" in proof && proof.variant === "present_matching");
  const settle = {
    variant: "probe",
    operationId,
    stepId,
    scope,
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 1,
  } as const;
  const reconcile = api["effect.reconcile.v1"];
  for (const bad of [{ probeEvidenceRef: "invented" }, { stepId: "pr" }, { reconcileAttempt: 2 }])
    await assert.rejects(reconcile({ ...settle, ...bad }), /probe_evidence_mismatch/);
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  const answer = await reconcile(settle);
  assert.equal(answer.receiptState, "verified");
  assert.equal(answer.completionEvidenceRef, proof.evidenceRef);
  assert.deepEqual(await reconcile(settle), answer);
  assert.equal(f.store.grant?.rows[0]?.state, "consumed");
  assert.equal(f.sends.length, 1);
  await f.send("pr");
});

// A lost open response must recover the PR number by operation marker, without another creation.
test("ambiguous PR creation can recover the exact merge target", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const open = f.host.openPr;
  f.host.openPr = async (input) => {
    await open(input);
    throw new Error("disconnected");
  };
  const { operationId } = f.store.op;
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
  const probe = f.host.probePr;
  const markers: string[] = [];
  f.host.probePr = async (input) => {
    markers.push(input.operationId ?? "");
    return probe(input);
  };
  const result = await f.probe("pr", "reconciling");
  assert.ok("variant" in result && result.variant === "present_matching");
  assert.deepEqual(markers, [operationId]);
  await f.api["effect.reconcile.v1"]({
    operationId,
    stepId: "pr",
    scope: f.proposal.scope,
    variant: "probe",
    probeEvidenceRef: result.evidenceRef,
    reconcileAttempt: 1,
  });
  await f.send("merge");
  assert.equal(f.sends.length, 3);
  assert.equal(f.store.grant?.state.tag, "consumed");
});

// Only definite non-mutation releases a reserved invocation. A fresh attempt runs every check again.
test("a definite rejection releases exactly once and only a new checked attempt sends", async () => {
  const f = fixture();
  await f.ready();
  const push = f.host.pushBranch;
  f.host.pushBranch = async () => ({ ok: false, error: { kind: "precondition_failed", expected: head, actual: old } });
  const request = f.request();
  const answer = await f.dispatch(request);
  assert.equal(answer.receiptState, "proposed");
  assert.deepEqual(
    f.store.grant?.rows.map((r) => r.state),
    ["released"],
  );
  f.host.pushBranch = push;
  assert.deepEqual(await f.dispatch(request), answer);
  assert.equal(f.sends.length, 0);
  await f.send("push");
  assert.equal(f.reads.length, 5);
  assert.deepEqual(
    f.store.grant?.rows.map((r) => r.state),
    ["consumed"],
  );
  assert.equal(f.sends.length, 1);
});

// An unavailable probe, absence, or another target cannot be used to retry or forge completion.
test("unproved calls retain the use to the end of the reconciliation budget", async () => {
  const f = fixture();
  await f.ready();
  let writes = 0;
  f.host.pushBranch = async () => {
    writes++;
    return { ok: false, error: { kind: "ambiguous", operation: "push", reason: "offline" } };
  };
  await f.dispatch(f.request());
  f.remote.ref = head;
  f.remote.target = "refs/heads/main";
  const wrong = await f.probe("push", "reconciling");
  assert.ok("code" in wrong && wrong.code === "probe_target_mismatch");
  f.host.probeRef = async () => {
    throw new Error("timeout");
  };
  assert.ok("code" in (await f.probe("push", "reconciling")));
  f.time.value += 7200000;
  f.host.probeRef = async () => ({
    ok: true,
    result: {
      variant: "absent",
      authoritative: false,
      observedAt: f.time.value,
      evidence: { probe: "ref_equals_sha", observedAtMs: f.time.value },
    },
  });
  const absent = await f.probe("push", "reconciling");
  assert.ok("variant" in absent && absent.variant === "absent");
  assert.equal(f.store.op.plan.tag, "needs_owner");
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  await f.dispatch(f.request());
  assert.equal(writes, 1);
  await assert.rejects(
    f.api["effect.reconcile.v1"]({
      operationId: f.store.op.operationId,
      scope: f.proposal.scope,
      stepId: "push",
      variant: "owner",
      decision: "retry",
      citationRef: "owner",
    }),
    /owner_reconciliation_unsupported/,
  );
});

// A different remote revision is a conflict, never evidence of this write.
test("conflicting observations stop the operation", async () => {
  const f = fixture();
  await f.ready();
  await f.dispatch(f.request());
  f.host.probeRef = async () => ({
    ok: true,
    result: {
      variant: "present_conflicting",
      targetId: f.remote.target,
      difference: { summary: "moved", mismatches: [{ field: "headSha", expected: head, actual: old }] },
      evidence: { probe: "ref_equals_sha", headSha: old, observedAtMs: f.time.value },
    },
  });
  const result = await f.probe();
  assert.ok("variant" in result && result.variant === "present_conflicting");
  assert.equal(f.store.op.plan.tag, "needs_owner");
  assert.equal(f.store.grant?.rows[0]?.state, "consumed");
});

// An activity retry can repeat the workflow's observed state after the first probe reply was lost.
test("a retried observation verifies the step even when the previous probe missed", async () => {
  const f = fixture();
  await f.ready();
  await f.dispatch(f.request());
  f.remote.target = "refs/heads/another";
  await f.probe();
  f.remote.target = "refs/heads/work/topic";
  const result = await f.probe();
  assert.ok("variant" in result && result.variant === "present_matching");
  assert.equal(f.store.op.plan.steps[0]?.receipt.tag, "verified");
  assert.equal(f.store.grant?.rows[0]?.state, "consumed");
  await f.send("pr");
});

// Even a plausible probe of the same head cannot substitute a different numbered PR.
test("the verified pull request must agree with the recorded receipt", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.dispatch(f.request("pr"));
  f.host.probePr = async () => ({
    ok: true,
    result: {
      variant: "present_matching",
      targetId: "org/repo#8",
      evidence: {
        probe: "pr_exists_matching",
        prNumber: 8,
        headSha: head,
        baseRef: "main",
        representationDigest: f.remote.bodyDigest,
        observedAtMs: f.time.value,
      },
    },
  });
  const result = await f.probe("pr");
  assert.ok("code" in result && result.code === "probe_target_mismatch");
  assert.equal(f.store.op.verifiedPrNumber, undefined);
});
