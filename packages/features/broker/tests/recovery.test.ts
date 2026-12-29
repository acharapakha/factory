import assert from "node:assert/strict";
import { test } from "node:test";
import { brokerActivities, readShipment } from "../src/activities/index.ts";
import { fixture, head, merged, old } from "./fakes.ts";

type Fixture = ReturnType<typeof fixture>;
const MINUTE = 60_000;

/** Ships up to the step, whose sender then dies after its reservation was stored and before the call. */
async function dies(f: Fixture, stepId: string) {
  await f.ready();
  for (const before of ["push", "pr"].slice(0, ["push", "pr", "merge"].indexOf(stepId))) await f.send(before);
  const request = f.request(stepId);
  f.store.afterCommit = () => Promise.reject(new Error("killed"));
  await assert.rejects(f.dispatch(request), /killed/);
  assert.equal((await f.dispatch(request)).receiptState, "uncertain");
  return { request, show: f.hide(), sent: f.sends.length };
}
const uses = (f: Fixture) => f.store.grant?.rows.map(({ state }) => state).at(-1);
const receiptOf = (f: Fixture, stepId: string) => f.store.op.plan.steps.find((s) => s.stepKey === stepId)?.receipt.tag;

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
  assert.equal((await f.dispatch(f.request())).receiptState, "uncertain");
  assert.equal((await f.dispatch(request)).receiptState, "uncertain");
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
  assert.equal((await api["effect.dispatch.v1"](request)).receiptState, "uncertain");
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
  for (const bad of [{ probeEvidenceRef: "invented" }, { stepId: "pr" }])
    await assert.rejects(reconcile({ ...settle, ...bad }), /probe_evidence_mismatch/);
  assert.equal(f.store.grant?.rows[0]?.state, "reserved");
  const answer = await reconcile(settle);
  assert.equal(answer.receiptState, "verified");
  assert.equal(answer.completionEvidenceRef, proof.evidenceRef);
  assert.equal((await api["effect.dispatch.v1"](request)).receiptState, "uncertain");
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

// A lost refusal must replay without another reservation.
test("a definite push rejection releases once and replays as denied", async () => {
  const f = fixture();
  await f.ready();
  const push = f.host.pushBranch;
  f.host.pushBranch = async () => ({ ok: false, error: { kind: "precondition_failed", expected: head, actual: old } });
  const request = f.request();
  const answer = await f.dispatch(request);
  assert.equal(answer.receiptState, "denied");
  assert.deepEqual(
    f.store.grant?.rows.map((r) => r.state),
    ["released"],
  );
  f.host.pushBranch = push;
  assert.deepEqual(await f.dispatch(request), answer);
  assert.equal(f.sends.length, 0);
  assert.equal(f.store.op.plan.tag, "refused");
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
  f.remote.target = "refs/heads/factory/item";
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

// A call that never left must not wait for the owner. Before the settle time nothing is released; after it, once.
for (const stepId of ["push", "pr", "merge"]) {
  test(`a ${stepId} whose sender died before the call is sent once, after the settle time`, async () => {
    const f = fixture();
    const { show, sent } = await dies(f, stepId);
    f.time.value += 5 * MINUTE - 1;
    await assert.rejects(f.probe(stepId, "reconciling"), { type: "absence_not_settled", nextRetryDelay: 1 });
    assert.deepEqual([receiptOf(f, stepId), uses(f)], ["reconciling", "reserved"]);
    f.time.value += 1;
    const proof = await f.probe(stepId, "reconciling");
    assert.ok("variant" in proof && proof.variant === "absent" && proof.authoritative);
    assert.deepEqual([receiptOf(f, stepId), uses(f)], ["proposed", "released"]);
    // The reply can get lost, so the activity runs again.
    assert.deepEqual(await f.probe(stepId, "reconciling"), proof);
    assert.equal(f.sends.length, sent);
    show();
    await f.send(stepId);
    assert.equal(f.sends.length, sent + 1);
    assert.equal(uses(f), "consumed");
  });
}

// The connector's declaration decides, and only together with a complete read.
test("an absence is no proof for a class that declares never, or after a partial read", async () => {
  const f = fixture();
  f.settleTimes.git_push = "never";
  await dies(f, "push");
  f.time.value += 60 * MINUTE;
  const found = await f.probe("push", "reconciling");
  assert.ok("variant" in found && found.variant === "absent" && !found.authoritative);
  f.settleTimes.git_push = "5m";
  const complete = f.host.probeRef;
  f.host.probeRef = async (input) => {
    const seen = await complete(input);
    assert.ok(seen.ok && seen.result.variant === "absent");
    return { ok: true, result: { ...seen.result, authoritative: false } };
  };
  await f.probe("push", "reconciling");
  assert.deepEqual([receiptOf(f, "push"), uses(f)], ["reconciling", "reserved"]);
  f.host.probeRef = complete;
  await f.probe("push", "reconciling");
  assert.deepEqual([receiptOf(f, "push"), uses(f)], ["proposed", "released"]);
});

// A request that was slow to land is the approved effect. It is adopted, and nothing is sent a second time.
test("a write that lands before the settle time is adopted", async () => {
  const f = fixture();
  const { show, sent } = await dies(f, "pr");
  await f.probe("pr", "reconciling");
  f.time.value += 4 * MINUTE;
  show();
  const approved = f.store.op.steps.find(({ facts }) => facts.stepId === "pr")?.rendered;
  assert.ok(approved);
  f.remote.bodyDigest = approved.digest;
  const found = await f.probe("pr", "reconciling");
  assert.ok("variant" in found && found.variant === "present_matching");
  const { operationId } = f.store.op;
  const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 2 } as const;
  await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "pr", scope: f.proposal.scope });
  assert.equal(f.sends.length, sent);
  assert.equal(uses(f), "consumed");
});

test("a local push refusal after an earlier attempt follows the unreadable-host retry path", async () => {
  const f = fixture(true);
  const { show } = await dies(f, "push");
  f.time.value += 5 * MINUTE;
  await f.probe("push", "reconciling");
  show();
  const push = f.host.pushBranch;
  f.host.pushBranch = async () => ({
    ok: false,
    error: { kind: "precondition_failed", expected: old, actual: head, reason: "host_unreadable", notSent: true },
  });
  assert.partialDeepStrictEqual(await f.dispatch(f.request()), {
    receiptState: "proposed",
    recoveryRef: "host_unreadable",
  });
  assert.equal(uses(f), "released");
  f.host.pushBranch = push;
  await f.send("push");
});

test("an already-current branch satisfies the push dependency under the PR update approval", async () => {
  const f = fixture(true);
  f.store.source.expectedOldRevision = f.remote.ref = head;
  await f.ready();
  const read = f.host.probeRef;
  const probes: Parameters<typeof read>[0][] = [];
  f.host.probeRef = async (input) => {
    probes.push(input);
    return read(input);
  };
  assert.equal((await f.dispatch(f.request())).receiptState, "observed");
  assert.deepEqual(f.sends, []);
  await f.probe();
  const { repo, baseBranch, baseRevision, branch } = f.store.source;
  assert.deepEqual(probes, [
    { repo, branch: baseBranch, expectedSha: baseRevision },
    { repo, branch, expectedSha: head },
  ]);
  await f.send("pr");
  assert.equal(f.sends.length, 1);
  assert.partialDeepStrictEqual(f.sends[0], { prNumber: 7 });
});

test("a matching SHA on a different ref cannot satisfy an already-current push", async () => {
  const f = fixture(true);
  f.store.source.expectedOldRevision = f.remote.ref = head;
  await f.ready();
  f.remote.target = "refs/heads/other";
  assert.equal((await f.dispatch(f.request())).receiptState, "observed");
  await f.probe();
  assert.notEqual(receiptOf(f, "push"), "verified");
  await assert.rejects(f.dispatch(f.request("pr")), /dependencies_not_verified/);
  assert.deepEqual(f.sends, []);
});

test("a lost push can be retried after the settle time when the item's exact ref still shows the approved lease", async () => {
  for (const [branch, observedSha, observedRef] of [
    ["factory/item", old, "refs/heads/factory/item"],
    ["other", old, "refs/heads/other"],
    ["factory/item", old, "refs/heads/other"],
    ["factory/item", merged, "refs/heads/factory/item"],
  ] as const) {
    const f = fixture(true, branch);
    await f.ready();
    const push = f.host.pushBranch;
    f.host.pushBranch = async () => {
      throw new Error("lost reply");
    };
    const read = f.host.probeRef;
    f.host.probeRef = async (input) => {
      const found = await read(input);
      if (!found.ok || found.result.variant !== "present_matching" || f.remote.ref === head) return found;
      return {
        ok: true,
        result: {
          ...found.result,
          variant: "present_conflicting",
          difference: {
            summary: "different SHA",
            mismatches: [{ field: "headSha", expected: head, actual: observedSha }],
          },
        },
      };
    };
    assert.equal((await f.dispatch(f.request())).receiptState, "uncertain");
    f.remote.ref = observedSha;
    f.remote.target = observedRef;
    if (branch !== "factory/item" || observedRef !== "refs/heads/factory/item" || observedSha !== old) {
      f.time.value += 5 * MINUTE;
      assert.partialDeepStrictEqual(await f.probe("push", "reconciling"), { variant: "present_conflicting" });
      assert.deepEqual([receiptOf(f, "push"), uses(f)], ["needs_owner", "reserved"]);
      continue;
    }
    f.time.value += 5 * MINUTE - 1;
    await assert.rejects(f.probe("push", "reconciling"), { type: "absence_not_settled", nextRetryDelay: 1 });
    assert.equal(uses(f), "reserved");
    f.time.value += 1;
    assert.partialDeepStrictEqual(await f.probe("push", "reconciling"), { variant: "absent", authoritative: true });
    assert.equal(uses(f), "released");
    f.host.pushBranch = push;
    await f.send("push");
    assert.partialDeepStrictEqual(f.sends[0], { expectedOldSha: old });
  }
});

// Git outlives its worker, so the first push can land after its absence was proved, before or after the new check. The
// host refuses the second one. That must end in the approved commit being adopted, not in a refusal of the operation.
for (const when of ["before the check", "during the push"]) {
  test(`a push that lands ${when} of the second attempt is adopted`, async () => {
    const f = fixture();
    const { show } = await dies(f, "push");
    f.time.value += 5 * MINUTE;
    await f.probe("push", "reconciling");
    show();
    if (when === "before the check") f.remote.ref = head;
    f.host.pushBranch = async () => {
      f.remote.ref = head;
      return { ok: false, error: { kind: "precondition_failed", expected: "absent", actual: "different" } };
    };
    assert.equal((await f.dispatch(f.request("push"))).receiptState, "uncertain");
    const found = await f.probe("push", "reconciling");
    assert.ok("variant" in found && found.variant === "present_matching");
    const { operationId } = f.store.op;
    const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
    await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "push", scope: f.proposal.scope });
    assert.equal(uses(f), "consumed");
    assert.equal(f.sends.length, 0);
    await f.send("pr");
  });
}

test("an existing pull request refuses the first open but can be a late result on retry", async () => {
  for (const retry of [false, true]) {
    const f = fixture();
    if (retry) {
      const { show } = await dies(f, "pr");
      f.time.value += 5 * MINUTE;
      assert.partialDeepStrictEqual(await f.probe("pr", "reconciling"), { variant: "absent", authoritative: true });
      show();
    } else {
      await f.ready();
      await f.send("push");
    }
    f.host.openPr = async (input) => {
      f.remote.bodyDigest = input.expectedRepresentationDigest;
      return { ok: false, error: { kind: "conflict", resource: "pr", reason: "pr_already_exists" } };
    };
    const answer = await f.dispatch(f.request("pr"));
    if (retry) {
      assert.equal(answer.receiptState, "uncertain");
      assert.partialDeepStrictEqual(await f.probe("pr", "reconciling"), { variant: "present_matching" });
    } else {
      assert.partialDeepStrictEqual(answer, {
        receiptState: "denied",
        recoveryRef: "operation_refused:pr_already_exists",
      });
    }
  }
});

/** What the host shows after the merge: the target branch is at the merge commit, and the pull request is closed. */
function mergeLands(f: Fixture) {
  const { liveFacts } = f.host;
  f.host.liveFacts = async (target) => {
    const read = await liveFacts(target);
    if (!read.ok) return read;
    const { pr_state } = read.value;
    const pr = pr_state.status === "known" && ({ ...pr_state.pr, state: "closed", merged: true } as const);
    const base_ref = { status: "known", state: "present", sha: merged } as const;
    const headIncludesBase = { status: "known", headSha: head, baseBranch: "main", baseSha: merged } as const;
    return {
      ok: true,
      value: {
        ...read.value,
        base_ref,
        headIncludesBase: { ...headIncludesBase, includesBase: false },
        pr_state: pr ? { status: "known", pr } : pr_state,
      },
    };
  };
}

// Why: the merge itself moves the target branch. If its answer got lost, that must never pass for somebody else's
// commit: the item would end as not merged although it was. A probe says what happened.
for (const when of ["the first call", "a call before the second check", "a call before the second one is refused"]) {
  test(`a merge whose answer was lost is found as merged: ${when}`, async () => {
    const f = fixture();
    const adopted = async () => {
      const found = await f.probe("merge", "reconciling");
      assert.ok("variant" in found && found.variant === "present_matching");
      const { operationId } = f.store.op;
      const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
      await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "merge", scope: f.proposal.scope });
      assert.equal(uses(f), "consumed");
      assert.equal(f.store.grant?.state.tag, "consumed");
      assert.equal(receiptOf(f, "merge"), "verified");
    };
    if (when === "the first call") {
      await f.ready();
      await f.send("push");
      await f.send("pr");
      f.host.mergePr = async () => {
        mergeLands(f);
        throw new Error("connection reset");
      };
      const request = f.request("merge");
      for (const ask of [request, request, f.request("merge")]) {
        const { receiptState, recoveryRef } = await f.dispatch(ask);
        assert.deepEqual([receiptState, recoveryRef], ["uncertain", undefined]);
      }
      return adopted();
    }
    const { show } = await dies(f, "merge");
    f.time.value += 5 * MINUTE;
    await f.probe("merge", "reconciling");
    assert.equal(receiptOf(f, "merge"), "proposed");
    show();
    const early = when === "a call before the second check";
    if (early) {
      mergeLands(f);
      // The branch moved, and whether by this merge can't be read. That is no reason to void anything.
      f.remote.facts.pr_state = { status: "unknown", reason: "timeout" };
      const waiting = await f.dispatch(f.request("merge"));
      assert.deepEqual([waiting.receiptState, waiting.recoveryRef], ["proposed", "host_unreadable"]);
      f.remote.facts = {};
    }
    f.host.mergePr = async () => {
      if (!early) mergeLands(f);
      const reason = "host_refused_merge";
      return { ok: false, error: { kind: "precondition_failed", reason, expected: "a", actual: "b" } };
    };
    const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
    assert.deepEqual([receiptState, recoveryRef], ["uncertain", undefined]);
    await adopted();
  });
}

// Why: the merge is done. Neither the end of the wait nor a check that is run again may end the item as not merged.
for (const late of ["the end of the wait", "a running check", "a failed check"]) {
  test(`a merge that landed after all is adopted in spite of ${late}`, async () => {
    const f = fixture();
    const { show } = await dies(f, "merge");
    f.time.value += 5 * MINUTE;
    await f.probe("merge", "reconciling");
    show();
    mergeLands(f);
    if (late === "the end of the wait") f.store.waitsUntil = new Date(f.time.value).toISOString();
    else f.remote.ci = late === "a running check" ? "pending" : "failed";
    f.host.mergePr = async () => ({
      ok: false,
      error: { kind: "precondition_failed", reason: "pr_not_open", expected: "a", actual: "b" },
    });
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "uncertain");
    const found = await f.probe("merge", "reconciling");
    assert.ok("variant" in found && found.variant === "present_matching");
  });
}

// Before anything was sent, nobody here can have put the commit there. That is a changed target like any other.
test("a first push does not take over a branch that already has the commit", async () => {
  const f = fixture();
  await f.ready();
  f.remote.ref = head;
  assert.equal((await f.dispatch(f.request("push"))).receiptState, "denied");
  assert.equal(f.store.op.attempts.at(-1)?.answer?.recoveryRef, "operation_refused:stale_lease");
});

// On a branch that others use, a push that lands late would be more than a leftover.
test("an absent push is no proof on a branch that is not the item's own", async () => {
  const f = fixture();
  f.store.source.branch = "factory/another";
  await dies(f, "push");
  f.time.value += 60 * MINUTE;
  const found = await f.probe("push", "reconciling");
  assert.ok("variant" in found && found.variant === "absent" && !found.authoritative);
  assert.equal(uses(f), "reserved");
});

// What was seen to succeed and is gone later was removed by someone. That is for the owner, never for a second write.
test("a write that was answered is never released, also when a probe came before the answer", async () => {
  for (const probedFirst of [false, true]) {
    const f = fixture();
    await f.ready();
    await f.send("push");
    const open = f.host.openPr;
    f.host.openPr = async (input) => {
      if (probedFirst) {
        f.hide();
        await f.probe("pr", "reconciling");
      }
      return open(input);
    };
    await f.dispatch(f.request("pr"));
    f.hide();
    f.time.value += 60 * MINUTE;
    const found = await f.probe("pr", probedFirst ? "reconciling" : "observed");
    assert.ok("variant" in found && found.variant === "absent" && !found.authoritative);
    assert.equal(uses(f), probedFirst ? "reserved" : "consumed");
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
    assert.equal(f.sends.length, 2);
  }
});

// What appears while a long list is read can be missing from it. Only a read that began after the settle time is proof.
test("a read that began before the settle time proves nothing, however long it took", async () => {
  const f = fixture();
  await dies(f, "pr");
  f.time.value += 5 * MINUTE - 1;
  const read = f.host.probePr;
  f.host.probePr = async (input) => {
    const found = await read(input);
    f.time.value += MINUTE;
    return found;
  };
  await assert.rejects(f.probe("pr", "reconciling"), { type: "absence_not_settled", nextRetryDelay: 1 });
  assert.equal(uses(f), "reserved");
  await f.probe("pr", "reconciling");
  assert.equal(uses(f), "released");
});

// The host's answer can arrive after the absence was proved. The write is then known, so the next attempt sends nothing
// and its use counts for it.
test("a success that is answered after the release blocks the next send", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const open = f.host.openPr;
  f.host.openPr = async (input) => {
    const show = f.hide();
    f.time.value += 5 * MINUTE;
    await f.probe("pr", "reconciling");
    assert.equal(uses(f), "released");
    show();
    return open(input);
  };
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
  assert.equal(f.sends.length, 2);
  await f.send("pr");
  assert.equal(f.sends.length, 2);
  assert.equal(uses(f), "consumed");
});

// The approval may be gone or the target changed by the time the absence is proved. Then nothing is sent.
test("after the proof the new attempt passes the whole check again", async () => {
  for (const change of ["void", "head"] as const) {
    const f = fixture();
    const { show, sent } = await dies(f, "pr");
    f.time.value += 5 * MINUTE;
    await f.probe("pr", "reconciling");
    show();
    assert.ok(f.store.grant);
    const { scope } = f.store.grant.state;
    if (change === "void") f.store.grant.state = { tag: "voided", scope, cause: "revoked" };
    else f.store.source.headRevision = old;
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "denied");
    assert.equal(f.sends.length, sent);
  }
});

// A process can sleep before the call. When it wakes, its absence may already count as proof.
test("a sender that was held up for over a minute sends nothing", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  f.store.afterCommit = async () => {
    f.store.afterCommit = async () => {
      f.time.value += MINUTE + 1;
    };
  };
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
  assert.equal(f.sends.length, 1);
  assert.equal(uses(f), "reserved");
});

// An old sender must take neither the turn nor the use of the attempt that replaced it.
test("a sender that wakes during the next attempt leaves that attempt alone", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  const [calling, answered] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let next: ReturnType<typeof f.dispatch> | undefined;
  f.store.afterCommit = async () => {
    const show = f.hide();
    f.time.value += 5 * MINUTE;
    await f.probe("pr", "reconciling");
    show();
    const open = f.host.openPr;
    f.host.openPr = async (input) => {
      calling.resolve();
      await answered.promise;
      return open(input);
    };
    next = f.dispatch(f.request("pr"));
    await calling.promise;
  };
  assert.equal((await f.dispatch(f.request("pr"))).receiptState, "uncertain");
  assert.equal(uses(f), "reserved");
  answered.resolve();
  assert.equal((await next)?.receiptState, "observed");
  assert.equal(f.sends.length, 2);
  assert.equal(uses(f), "consumed");
});

// Three crashes in a row are no accident. The owner decides, knowing that nothing was sent.
test("the third proved absence goes to the owner", async () => {
  const f = fixture();
  await dies(f, "pr");
  for (const left of [2, 1, 0]) {
    f.time.value += 5 * MINUTE;
    await f.probe("pr", "reconciling");
    assert.equal(uses(f), "released");
    assert.equal(receiptOf(f, "pr"), left ? "proposed" : "needs_owner");
    if (!left) break;
    f.store.afterCommit = () => Promise.reject(new Error("killed"));
    await assert.rejects(f.dispatch(f.request("pr")), /killed/);
  }
  assert.equal(f.sends.length, 1);
});

// Why: an earlier merge can land after its absence was proved. The owner must not read that nothing was merged, only
// because the settings changed or the item was paused meanwhile.
test("a merge that landed late is found, whatever became of the right to merge", async () => {
  const changes = [{ policyRevision: "next" }, { revocationClear: false }, { access: "acl_deny" }, "refused"];
  for (const change of changes) {
    const f = fixture();
    const { show, sent } = await dies(f, "merge");
    f.time.value += 5 * MINUTE;
    await f.probe("merge", "reconciling");
    assert.equal(receiptOf(f, "merge"), "proposed");
    assert.equal(readShipment(f.store.op).mergeTried, true, "the merge can still land");
    show();
    if (change === "refused")
      f.host.mergePr = async () => {
        mergeLands(f);
        const error = {
          kind: "precondition_failed",
          reason: "host_refused_merge",
          expected: "a",
          actual: "b",
        } as const;
        return { ok: false, error };
      };
    else mergeLands(f);
    if (typeof change === "object") Object.assign(f.store.access, change);
    const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
    assert.deepEqual([receiptState, recoveryRef], ["uncertain", undefined]);
    // Nothing is sent without the right to it.
    assert.equal(f.sends.length, sent);
    const found = await f.probe("merge", "reconciling");
    assert.ok("variant" in found && found.variant === "present_matching");
    const { operationId } = f.store.op;
    const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
    await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "merge", scope: f.proposal.scope });
    assert.equal(receiptOf(f, "merge"), "verified");
    assert.equal(uses(f), "consumed");
  }
});
