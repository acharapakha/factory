import { describe, expect, it } from "bun:test";
import { brokerActivities, readShipment } from "../src/activities/index.ts";
import { fixture, head, merged, old } from "./fakes.ts";

type Fixture = ReturnType<typeof fixture>;
const MINUTE = 60_000;
const roundProbe = (f: Fixture, stepId: string) =>
  f.api["effect.settleRound.v1"]({ operationId: f.store.op.operationId, scope: f.proposal.scope, stepId });

/** Ships up to the step, whose sender then dies after its reservation was stored and before the call. */
async function dies(f: Fixture, stepId: string) {
  await f.ready();
  for (const before of ["push", "pr"].slice(0, ["push", "pr", "merge"].indexOf(stepId))) await f.send(before);
  const request = f.request(stepId);
  f.store.afterCommit = () => Promise.reject(new Error("killed"));
  await expect(f.dispatch(request)).rejects.toThrow(/killed/);
  if ((await f.dispatch(request)).receiptState !== "uncertain") expect.unreachable();
  return { request, show: f.hide(), sent: f.sends.length };
}
const uses = (f: Fixture) => f.store.grant?.rows.map(({ state }) => state).at(-1);
const receiptOf = (f: Fixture, stepId: string) => f.store.op.plan.steps.find((s) => s.stepKey === stepId)?.receipt.tag;

function enableEmptyQueue(f: Fixture) {
  const { readQueue } = f.host;
  f.host.readQueue = async (target) => {
    const read = await readQueue(target);
    return read.ok ? { ok: true, value: { ...read.value, enabled: true } } : read;
  };
}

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

describe("recovery", () => {
  // An aborted reservation must never reach the host, even if a retry reuses the attempt ID.
  it("a failed reservation rolls back before the connector call", async () => {
    const f = fixture();
    await f.ready();
    const request = f.request();
    f.store.failCommit = true;
    await expect(f.dispatch(request)).rejects.toThrow(/commit_failed/);
    expect(f.sends).toStrictEqual([]);
    if (f.store.grant?.rows.length !== 0) expect.unreachable();
    await f.dispatch(request);
    if (f.sends.length !== 1) expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "consumed") expect.unreachable();
  });

  // A concurrent retry can arrive during the write or after its reply.
  it("concurrent dispatch, duplicate attempts and changed attempts cannot write twice", async () => {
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
    if (f.store.op.plan.steps[0]?.receipt.tag !== "dispatching") expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "reserved") expect.unreachable();
    if ((await f.dispatch(f.request())).receiptState !== "uncertain") expect.unreachable();
    if ((await f.dispatch(request)).receiptState !== "uncertain") expect.unreachable();
    finish.resolve();
    const answer = await sent;
    if (answer.receiptState !== "observed") expect.unreachable();
    expect(await f.dispatch(request)).toStrictEqual(answer);
    await expect(f.dispatch({ ...request, stepId: "pr" })).rejects.toThrow(/idempotency_conflict/);
    if (f.sends.length !== 1) expect.unreachable();
  });

  // Lost receipts survive process restart. Only evidence from this operation and step settles the reservation.
  it("a crash after sending recovers by probe and consumes once", async () => {
    const f = fixture();
    await f.ready();
    const request = f.request();
    const push = f.host.pushBranch;
    f.host.pushBranch = async (input) => {
      const result = await push(input);
      f.store.failCommit = true;
      return result;
    };
    await expect(f.dispatch(request)).rejects.toThrow(/commit_failed/);
    const api = brokerActivities(f.deps);
    if (f.store.grant?.rows[0]?.state !== "reserved") expect.unreachable();
    if ((await api["effect.dispatch.v1"](request)).receiptState !== "uncertain") expect.unreachable();
    const { operationId, stepId, scope } = request;
    const proof = await api["effect.probe.v1"]({ operationId, stepId, scope, from: "reconciling" });
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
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
      await expect(reconcile({ ...settle, ...bad })).rejects.toThrow(/probe_evidence_mismatch/);
    if (f.store.grant?.rows[0]?.state !== "reserved") expect.unreachable();
    const answer = await reconcile(settle);
    if (answer.receiptState !== "verified") expect.unreachable();
    expect(answer.completionEvidenceRef).toBe(proof.evidenceRef);
    if ((await api["effect.dispatch.v1"](request)).receiptState !== "uncertain") expect.unreachable();
    expect(await reconcile(settle)).toStrictEqual(answer);
    expect<unknown>(f.store.grant?.rows[0]?.state).toBe("consumed");
    if (f.sends.length !== 1) expect.unreachable();
    await f.send("pr");
  });

  it("a round can still prove a sent merge after its ordinary probe budget was spent", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    const send = f.host.mergePr;
    f.host.mergePr = async (input) => {
      const merged = await send(input);
      f.store.failCommit = true;
      return merged;
    };
    const { operationId, stepId, scope, ...rest } = f.request("merge");
    await expect(f.dispatch({ operationId, stepId, scope, ...rest })).rejects.toThrow(/commit_failed/);
    const probe = f.host.probeMerge;
    f.host.probeMerge = async () => ({
      ok: false,
      failure: { code: "timeout", retryable: true, reason: "offline" },
    });
    f.time.value += 3 * 60 * MINUTE;
    await f.probe("merge", "reconciling");
    expect([receiptOf(f, stepId), uses(f)]).toStrictEqual(["needs_owner", "reserved"]);

    const recover = () => f.api["effect.settleRound.v1"]({ operationId, stepId, scope });
    await expect(recover()).resolves.toMatchObject({ code: "timeout" });
    await expect(recover()).resolves.toMatchObject({ code: "timeout" });
    expect([receiptOf(f, stepId), uses(f)]).toStrictEqual(["needs_owner", "reserved"]);
    f.host.probeMerge = probe;
    await expect(recover()).resolves.toMatchObject({ variant: "present_matching" });
    expect([f.store.op.plan.tag, uses(f), f.sends.length]).toStrictEqual(["complete", "consumed", 3]);
  });

  it("closes a merge that never reached the host even after the base moves", async () => {
    const f = fixture();
    await dies(f, "merge");
    f.remote.target = head;
    f.host.probeMerge = async ({ repo, prNumber }) => ({
      ok: true,
      result: {
        variant: "present_conflicting",
        targetId: `${repo.owner}/${repo.name}#${prNumber}`,
        difference: {
          summary: "The base moved and the pull request is unmerged",
          mismatches: [{ field: "baseSha", expected: f.store.op.source.baseRevision, actual: f.remote.target }],
        },
        evidence: { probe: "pr_merged_at_sha", merged: false, prNumber, observedAtMs: f.time.value },
      },
    });
    f.time.value += 6 * MINUTE;
    const proof = await roundProbe(f, "merge");
    expect(proof).toMatchObject({ variant: "absent", authoritative: true });
    expect([f.store.op.plan.tag, uses(f), f.sends.length]).toStrictEqual(["abandoned", "released", 2]);
    expect(f.store.grant?.state).toMatchObject({ tag: "voided", cause: "item_cancelled" });
  });

  it("closes a merge only on a fresh reading, never on an absence stored before", async () => {
    const f = fixture();
    await dies(f, "merge");
    f.time.value += 6 * MINUTE;
    expect(await f.probe("merge", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
    expect(uses(f)).toBe("released");
    const { probeMerge } = f.host;
    const before = structuredClone([f.store.op, f.store.grant]);
    f.host.probeMerge = async () => {
      throw new Error("The host can't be reached");
    };
    expect(await roundProbe(f, "merge")).toMatchObject({ code: "probe_unavailable", retryable: true });
    expect([f.store.op, f.store.grant]).toStrictEqual(before);
    f.host.probeMerge = probeMerge;
    const proof = await roundProbe(f, "merge");
    expect(proof).toMatchObject({ variant: "absent", authoritative: true });
    expect(f.store.op.plan).toMatchObject({
      tag: "abandoned",
      decisionRef: "evidenceRef" in proof ? proof.evidenceRef : expect.unreachable(),
    });
    expect(uses(f)).toBe("released");
    expect(f.store.grant?.state.tag).toBe("voided");
  });

  it("closes a definitively refused pull request after proving the push", async () => {
    const f = fixture();
    await f.ready();
    const send = f.host.pushBranch;
    f.host.pushBranch = async (input) => {
      const result = await send(input);
      f.store.failCommit = true;
      return result;
    };
    await expect(f.dispatch(f.request())).rejects.toThrow(/commit_failed/);
    expect(await roundProbe(f, "push")).toMatchObject({ variant: "present_matching" });
    Object.assign(f.store.access, { access: "deny" });
    expect(await f.dispatch(f.request("pr"))).toMatchObject({
      receiptState: "denied",
      recoveryRef: "access_withdrawn",
    });
    expect([f.store.op.plan.tag, uses(f), f.sends.length]).toStrictEqual(["abandoned", "consumed", 1]);
    expect(f.store.grant?.state.tag).toBe("voided");
  });

  it.each(["absent", "merged"] as const)(
    "rechecks a rate-limited enqueue after withdrawal when the queue is empty and the merge is %s",
    async (outcome) => {
      const f = fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      enableEmptyQueue(f);
      f.host.enqueuePr = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
      expect(await f.dispatch(f.request("merge"))).toMatchObject({ receiptState: "proposed" });
      expect(f.store.op.queued).toBe(true);
      f.store.access.revocationClear = false;
      const show = f.hide();
      const before = structuredClone([f.store.op, f.store.grant]);

      f.time.value += 4 * MINUTE;
      expect(await roundProbe(f, "merge")).toMatchObject({ variant: "absent", authoritative: false });
      expect([f.store.op, f.store.grant]).toStrictEqual(before);

      f.time.value += 2 * MINUTE;
      if (outcome === "merged") {
        show();
        const { probeMerge } = f.host;
        let reads = 0;
        f.host.probeMerge = async (target) => {
          reads++;
          return probeMerge(target);
        };
        expect(await roundProbe(f, "merge")).toMatchObject({ code: "queue_unsettled", retryable: true });
        expect(reads).toBe(1);
        expect([f.store.op, f.store.grant]).toStrictEqual(before);
      } else {
        expect(await roundProbe(f, "merge")).toMatchObject({ variant: "absent", authoritative: true });
        expect(f.store.op.plan.tag).toBe("abandoned");
        expect(f.store.grant?.state).toMatchObject({ tag: "voided", cause: "item_cancelled" });
      }
    },
  );

  it("rechecks a lagging empty queue without using an earlier attempt's absence", async () => {
    const f = fixture();
    enableEmptyQueue(f);
    await dies(f, "merge");
    f.time.value += 6 * MINUTE;
    expect(await f.probe("merge", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
    f.host.enqueuePr = async () => ({
      ok: true,
      value: {
        id: "entry",
        state: "queued",
        position: 1,
        enqueuedAt: new Date(f.time.value).toISOString(),
        headSha: head,
        groupBaseSha: null,
        groupHeadSha: null,
      },
    });
    expect(await f.dispatch(f.request("merge"))).toMatchObject({ receiptState: "proposed" });
    expect(f.store.op.queued).toBe(true);
    const before = structuredClone([f.store.op, f.store.grant]);
    expect(await roundProbe(f, "merge")).toMatchObject({ variant: "absent", authoritative: false });
    expect([f.store.op, f.store.grant]).toStrictEqual(before);

    // The settle time passes while the queue is read, so its answer can still be too old.
    const { readQueue } = f.host;
    f.host.readQueue = async (target) => {
      const read = await readQueue(target);
      f.time.value += 6 * MINUTE;
      return read;
    };
    expect(await roundProbe(f, "merge")).toMatchObject({ variant: "absent", authoritative: false });
    expect([f.store.op, f.store.grant]).toStrictEqual(before);
  });

  it.each(["proposed", "needs_owner", "denied"] as const)(
    "checks the queue before using a stored merge absence with a %s receipt",
    async (receipt) => {
      const f = fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      const entry = {
        id: "entry",
        state: "queued",
        position: 1,
        enqueuedAt: new Date(f.time.value).toISOString(),
        headSha: head,
        groupBaseSha: null,
        groupHeadSha: null,
      } as const;
      const readQueue = f.host.readQueue;
      let status: "not_queued" | "waiting" | "unreadable" | "merged" = "not_queued";
      let queueCommit = old;
      f.host.readQueue = async (target) => {
        if (status === "unreadable") throw new Error("offline");
        const read = await readQueue(target);
        if (!read.ok) return read;
        const { current } = read.value;
        const observed =
          status === "waiting"
            ? { ...current, status, entry }
            : status === "merged"
              ? { ...current, status, mergeCommitSha: queueCommit }
              : current;
        return { ok: true, value: { ...read.value, enabled: true, current: observed } };
      };
      f.host.enqueuePr = async () => {
        status = "waiting";
        f.store.failCommit = true;
        return { ok: true, value: entry };
      };
      await expect(f.dispatch(f.request("merge"))).rejects.toThrow(/commit_failed/);
      const show = f.hide();
      f.time.value += (receipt === "needs_owner" ? 180 : 6) * MINUTE;
      // The queue read can lag the enqueue. Recovery must recheck after an absence recorded on that read.
      status = "not_queued";
      expect(await f.probe("merge", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
      if (receipt === "denied") {
        f.store.access.revocationClear = false;
        expect(await f.dispatch(f.request("merge"))).toMatchObject({ receiptState: "denied" });
      }
      status = "waiting";
      expect(receiptOf(f, "merge")).toBe(receipt);
      const before = structuredClone([f.store.op, f.store.grant]);
      await expect(roundProbe(f, "merge")).resolves.toMatchObject({ retryable: true });
      status = "unreadable";
      await expect(roundProbe(f, "merge")).resolves.toMatchObject({ retryable: true });
      expect([f.store.op, f.store.grant]).toStrictEqual(before);

      status = "merged";
      // A queue result still needs matching merge evidence.
      await expect(roundProbe(f, "merge")).resolves.toMatchObject({ retryable: true });
      show();
      await expect(roundProbe(f, "merge")).resolves.toMatchObject({ retryable: true });
      expect([f.store.op, f.store.grant]).toStrictEqual(before);
      queueCommit = merged;
      await expect(roundProbe(f, "merge")).resolves.toMatchObject({ variant: "present_matching" });
      expect(f.store.op.plan.tag).toBe("complete");
      expect(f.sends).toHaveLength(2);
    },
  );

  it("an unknown round probe keeps the operation and invocation as stored", async () => {
    const f = fixture();
    await dies(f, "merge");
    const before = structuredClone(f.store.op);
    expect(await roundProbe(f, "merge")).toMatchObject({ variant: "absent", authoritative: false });
    expect(f.store.op).toStrictEqual(before);
    expect(uses(f)).toBe("reserved");
  });

  // A lost open response must recover the PR number by operation marker, without another creation.
  it("ambiguous PR creation can recover the exact merge target", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    const open = f.host.openPr;
    f.host.openPr = async (input) => {
      await open(input);
      throw new Error("disconnected");
    };
    const { operationId } = f.store.op;
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    const probe = f.host.probePr;
    const markers: string[] = [];
    f.host.probePr = async (input) => {
      markers.push(input.operationId ?? "");
      return probe(input);
    };
    const result = await f.probe("pr", "reconciling");
    if (!("variant" in result && result.variant === "present_matching")) expect.unreachable();
    expect(markers).toStrictEqual([operationId]);
    await f.api["effect.reconcile.v1"]({
      operationId,
      stepId: "pr",
      scope: f.proposal.scope,
      variant: "probe",
      probeEvidenceRef: result.evidenceRef,
      reconcileAttempt: 1,
    });
    await f.send("merge");
    if (f.sends.length !== 3) expect.unreachable();
    if (f.store.grant?.state.tag !== "consumed") expect.unreachable();
  });

  // A lost refusal must replay without another reservation.
  it("a definite push rejection releases once and replays as denied", async () => {
    const f = fixture();
    await f.ready();
    const push = f.host.pushBranch;
    f.host.pushBranch = async () => ({
      ok: false,
      error: { kind: "precondition_failed", expected: head, actual: old },
    });
    const request = f.request();
    const answer = await f.dispatch(request);
    if (answer.receiptState !== "denied") expect.unreachable();
    expect(f.store.grant?.rows.map((r) => r.state)).toStrictEqual(["released"]);
    f.host.pushBranch = push;
    expect(await f.dispatch(request)).toStrictEqual(answer);
    if (f.sends.length !== 0) expect.unreachable();
    if (f.store.op.plan.tag !== "refused") expect.unreachable();
  });

  // An unavailable probe, absence, or another target cannot be used to retry or forge completion.
  it("unproved calls retain the use to the end of the reconciliation budget", async () => {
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
    if (!("code" in wrong && wrong.code === "probe_target_mismatch")) expect.unreachable();
    f.host.probeRef = async () => {
      throw new Error("timeout");
    };
    if (!("code" in (await f.probe("push", "reconciling")))) expect.unreachable();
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
    if (!("variant" in absent && absent.variant === "absent")) expect.unreachable();
    if (f.store.op.plan.tag !== "needs_owner") expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "reserved") expect.unreachable();
    await f.dispatch(f.request());
    if (writes !== 1) expect.unreachable();
    await expect(
      f.api["effect.reconcile.v1"]({
        operationId: f.store.op.operationId,
        scope: f.proposal.scope,
        stepId: "push",
        variant: "owner",
        decision: "retry",
        citationRef: "owner",
      }),
    ).rejects.toThrow(/owner_reconciliation_unsupported/);
  });

  // A different remote revision is a conflict, never evidence of this write.
  it("conflicting observations stop the operation", async () => {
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
    if (!("variant" in result && result.variant === "present_conflicting")) expect.unreachable();
    if (f.store.op.plan.tag !== "needs_owner") expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "consumed") expect.unreachable();
  });

  // An activity retry can repeat the workflow's observed state after the first probe reply was lost.
  it("a retried observation verifies the step even when the previous probe missed", async () => {
    const f = fixture();
    await f.ready();
    await f.dispatch(f.request());
    f.remote.target = "refs/heads/another";
    await f.probe();
    f.remote.target = "refs/heads/factory/item";
    const result = await f.probe();
    if (!("variant" in result && result.variant === "present_matching")) expect.unreachable();
    if (f.store.op.plan.steps[0]?.receipt.tag !== "verified") expect.unreachable();
    if (f.store.grant?.rows[0]?.state !== "consumed") expect.unreachable();
    await f.send("pr");
  });

  // Even a plausible probe of the same head cannot substitute a different numbered PR.
  it("the verified pull request must agree with the recorded receipt", async () => {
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
    if (!("code" in result && result.code === "probe_target_mismatch")) expect.unreachable();
    if (f.store.op.verifiedPrNumber !== undefined) expect.unreachable();
  });

  // A call that never left must not wait for the owner. Before the settle time nothing is released; after it, once.
  for (const stepId of ["push", "pr", "merge"]) {
    it(`a ${stepId} whose sender died before the call is sent once, after the settle time`, async () => {
      const f = fixture();
      const { show, sent } = await dies(f, stepId);
      f.time.value += 5 * MINUTE - 1;
      await expect(f.probe(stepId, "reconciling")).rejects.toMatchObject({
        type: "absence_not_settled",
        nextRetryDelay: 1,
      });
      expect([receiptOf(f, stepId), uses(f)]).toStrictEqual(["reconciling", "reserved"]);
      f.time.value += 1;
      const proof = await f.probe(stepId, "reconciling");
      if (!("variant" in proof && proof.variant === "absent" && proof.authoritative)) expect.unreachable();
      expect([receiptOf(f, stepId), uses(f)]).toStrictEqual(["proposed", "released"]);
      // The reply can get lost, so the activity runs again.
      expect(await f.probe(stepId, "reconciling")).toStrictEqual(proof);
      if (f.sends.length !== sent) expect.unreachable();
      show();
      await f.send(stepId);
      expect(f.sends.length).toBe(sent + 1);
      expect(uses(f)).toBe("consumed");
    });
  }

  // The connector's declaration decides, and only together with a complete read.
  it("an absence is no proof for a class that declares never, or after a partial read", async () => {
    const f = fixture();
    f.settleTimes.git_push = "never";
    await dies(f, "push");
    f.time.value += 60 * MINUTE;
    const found = await f.probe("push", "reconciling");
    if (!("variant" in found && found.variant === "absent" && !found.authoritative)) expect.unreachable();
    f.settleTimes.git_push = "5m";
    const complete = f.host.probeRef;
    f.host.probeRef = async (input) => {
      const seen = await complete(input);
      if (!(seen.ok && seen.result.variant === "absent")) expect.unreachable();
      return { ok: true, result: { ...seen.result, authoritative: false } };
    };
    await f.probe("push", "reconciling");
    expect([receiptOf(f, "push"), uses(f)]).toStrictEqual(["reconciling", "reserved"]);
    f.host.probeRef = complete;
    await f.probe("push", "reconciling");
    expect([receiptOf(f, "push"), uses(f)]).toStrictEqual(["proposed", "released"]);
  });

  // A request that was slow to land is the approved effect. It is adopted, and nothing is sent a second time.
  it("a write that lands before the settle time is adopted", async () => {
    const f = fixture();
    const { show, sent } = await dies(f, "pr");
    await f.probe("pr", "reconciling");
    f.time.value += 4 * MINUTE;
    show();
    const approved = f.store.op.steps.find(({ facts }) => facts.stepId === "pr")?.rendered;
    if (!approved) expect.unreachable();
    f.remote.bodyDigest = approved.digest;
    const found = await f.probe("pr", "reconciling");
    if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
    const { operationId } = f.store.op;
    const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 2 } as const;
    await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "pr", scope: f.proposal.scope });
    if (f.sends.length !== sent) expect.unreachable();
    expect(uses(f)).toBe("consumed");
  });

  it("a local push refusal after an earlier attempt follows the unreadable-host retry path", async () => {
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
    expect(await f.dispatch(f.request())).toMatchObject({
      receiptState: "proposed",
      recoveryRef: "host_unreadable",
    });
    expect(uses(f)).toBe("released");
    f.host.pushBranch = push;
    await f.send("push");
  });

  it("an already-current branch satisfies the push dependency under the PR update approval", async () => {
    const f = fixture(true);
    f.store.source.expectedOldRevision = f.remote.ref = head;
    await f.ready();
    const read = f.host.probeRef;
    const probes: Parameters<typeof read>[0][] = [];
    f.host.probeRef = async (input) => {
      probes.push(input);
      return read(input);
    };
    if ((await f.dispatch(f.request())).receiptState !== "observed") expect.unreachable();
    expect(f.sends).toStrictEqual([]);
    await f.probe();
    const { repo, baseBranch, baseRevision, branch } = f.store.source;
    expect(probes).toStrictEqual([
      { repo, branch: baseBranch, expectedSha: baseRevision },
      { repo, branch, expectedSha: head },
    ]);
    await f.send("pr");
    if (f.sends.length !== 1) expect.unreachable();
    expect(f.sends[0]).toMatchObject({ prNumber: 7 });
  });

  it("a matching SHA on a different ref cannot satisfy an already-current push", async () => {
    const f = fixture(true);
    f.store.source.expectedOldRevision = f.remote.ref = head;
    await f.ready();
    f.remote.target = "refs/heads/other";
    if ((await f.dispatch(f.request())).receiptState !== "observed") expect.unreachable();
    await f.probe();
    expect(receiptOf(f, "push")).not.toBe("verified");
    await expect(f.dispatch(f.request("pr"))).rejects.toThrow(/dependencies_not_verified/);
    expect(f.sends).toStrictEqual([]);
  });

  it("a lost push can be retried after the settle time when the item's exact ref still shows the approved lease", async () => {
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
      if ((await f.dispatch(f.request())).receiptState !== "uncertain") expect.unreachable();
      f.remote.ref = observedSha;
      f.remote.target = observedRef;
      if (branch !== "factory/item" || observedRef !== "refs/heads/factory/item" || observedSha !== old) {
        f.time.value += 5 * MINUTE;
        expect(await f.probe("push", "reconciling")).toMatchObject({ variant: "present_conflicting" });
        expect([receiptOf(f, "push"), uses(f)]).toStrictEqual(["needs_owner", "reserved"]);
        continue;
      }
      f.time.value += 5 * MINUTE - 1;
      await expect(f.probe("push", "reconciling")).rejects.toMatchObject({
        type: "absence_not_settled",
        nextRetryDelay: 1,
      });
      expect(uses(f)).toBe("reserved");
      f.time.value += 1;
      expect(await f.probe("push", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
      expect(uses(f)).toBe("released");
      f.host.pushBranch = push;
      await f.send("push");
      expect(f.sends[0]).toMatchObject({ expectedOldSha: old });
    }
  });

  // Git outlives its worker, so the first push can land after its absence was proved, before or after the new check. The
  // host refuses the second one. That must end in the approved commit being adopted, not in a refusal of the operation.
  for (const when of ["before the check", "during the push"]) {
    it(`a push that lands ${when} of the second attempt is adopted`, async () => {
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
      if ((await f.dispatch(f.request("push"))).receiptState !== "uncertain") expect.unreachable();
      const found = await f.probe("push", "reconciling");
      if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
      const { operationId } = f.store.op;
      const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
      await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "push", scope: f.proposal.scope });
      expect(uses(f)).toBe("consumed");
      if (f.sends.length !== 0) expect.unreachable();
      await f.send("pr");
    });
  }

  it("an existing pull request refuses the first open but can be a late result on retry", async () => {
    for (const retry of [false, true]) {
      const f = fixture();
      if (retry) {
        const { show } = await dies(f, "pr");
        f.time.value += 5 * MINUTE;
        expect(await f.probe("pr", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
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
        if (answer.receiptState !== "uncertain") expect.unreachable();
        expect(await f.probe("pr", "reconciling")).toMatchObject({ variant: "present_matching" });
      } else {
        expect(answer).toMatchObject({
          receiptState: "denied",
          recoveryRef: "operation_refused:pr_already_exists",
        });
      }
    }
  });

  // Why: the merge itself moves the target branch. If its answer got lost, that must never pass for somebody else's
  // commit: the item would end as not merged although it was. A probe says what happened.
  for (const when of ["the first call", "a call before the second check", "a call before the second one is refused"]) {
    it(`a merge whose answer was lost is found as merged: ${when}`, async () => {
      const f = fixture();
      const adopted = async () => {
        const found = await f.probe("merge", "reconciling");
        if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
        const { operationId } = f.store.op;
        const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
        await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "merge", scope: f.proposal.scope });
        expect(uses(f)).toBe("consumed");
        if (f.store.grant?.state.tag !== "consumed") expect.unreachable();
        expect(receiptOf(f, "merge")).toBe("verified");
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
          expect([receiptState, recoveryRef]).toStrictEqual(["uncertain", undefined]);
        }
        return adopted();
      }
      const { show } = await dies(f, "merge");
      f.time.value += 5 * MINUTE;
      await f.probe("merge", "reconciling");
      expect(receiptOf(f, "merge")).toBe("proposed");
      show();
      const early = when === "a call before the second check";
      if (early) {
        mergeLands(f);
        // The branch moved, and whether by this merge can't be read. That is no reason to void anything.
        f.remote.facts.pr_state = { status: "unknown", reason: "timeout" };
        const waiting = await f.dispatch(f.request("merge"));
        expect([waiting.receiptState, waiting.recoveryRef]).toStrictEqual(["proposed", "host_unreadable"]);
        f.remote.facts = {};
      }
      f.host.mergePr = async () => {
        if (!early) mergeLands(f);
        const reason = "host_refused_merge";
        return { ok: false, error: { kind: "precondition_failed", reason, expected: "a", actual: "b" } };
      };
      const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
      expect([receiptState, recoveryRef]).toStrictEqual(["uncertain", undefined]);
      await adopted();
    });
  }

  // Why: the merge is done. Neither the end of the wait nor a check that is run again may end the item as not merged.
  for (const late of ["the end of the wait", "a running check", "a failed check"]) {
    it(`a merge that landed after all is adopted in spite of ${late}`, async () => {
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
      if ((await f.dispatch(f.request("merge"))).receiptState !== "uncertain") expect.unreachable();
      const found = await f.probe("merge", "reconciling");
      if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
    });
  }

  // Before anything was sent, nobody here can have put the commit there. That is a changed target like any other.
  it("a first push does not take over a branch that already has the commit", async () => {
    const f = fixture();
    await f.ready();
    f.remote.ref = head;
    if ((await f.dispatch(f.request("push"))).receiptState !== "denied") expect.unreachable();
    if (f.store.op.attempts.at(-1)?.answer?.recoveryRef !== "operation_refused:stale_lease") expect.unreachable();
  });

  // On a branch that others use, a push that lands late would be more than a leftover.
  it("an absent push is no proof on a branch that is not the item's own", async () => {
    const f = fixture();
    f.store.source.branch = "factory/another";
    await dies(f, "push");
    f.time.value += 60 * MINUTE;
    const found = await f.probe("push", "reconciling");
    if (!("variant" in found && found.variant === "absent" && !found.authoritative)) expect.unreachable();
    expect(uses(f)).toBe("reserved");
  });

  // What was seen to succeed and is gone later was removed by someone. That is for the owner, never for a second write.
  it("a write that was answered is never released, also when a probe came before the answer", async () => {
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
      if (!("variant" in found && found.variant === "absent" && !found.authoritative)) expect.unreachable();
      expect(uses(f)).toBe(probedFirst ? "reserved" : "consumed");
      if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
      if (f.sends.length !== 2) expect.unreachable();
    }
  });

  // What appears while a long list is read can be missing from it. Only a read that began after the settle time is proof.
  it("a read that began before the settle time proves nothing, however long it took", async () => {
    const f = fixture();
    await dies(f, "pr");
    f.time.value += 5 * MINUTE - 1;
    const read = f.host.probePr;
    f.host.probePr = async (input) => {
      const found = await read(input);
      f.time.value += MINUTE;
      return found;
    };
    await expect(f.probe("pr", "reconciling")).rejects.toMatchObject({
      type: "absence_not_settled",
      nextRetryDelay: 1,
    });
    expect(uses(f)).toBe("reserved");
    await f.probe("pr", "reconciling");
    expect(uses(f)).toBe("released");
  });

  // The host's answer can arrive after the absence was proved. The write is then known, so the next attempt sends nothing
  // and its use counts for it.
  it("a success that is answered after the release blocks the next send", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    const open = f.host.openPr;
    f.host.openPr = async (input) => {
      const show = f.hide();
      f.time.value += 5 * MINUTE;
      await f.probe("pr", "reconciling");
      expect(uses(f)).toBe("released");
      show();
      return open(input);
    };
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    if (f.sends.length !== 2) expect.unreachable();
    await f.send("pr");
    if (f.sends.length !== 2) expect.unreachable();
    expect(uses(f)).toBe("consumed");
  });

  // The approval may be gone or the target changed by the time the absence is proved. Then nothing is sent.
  it("after the proof the new attempt passes the whole check again", async () => {
    for (const change of ["void", "head"] as const) {
      const f = fixture();
      const { show, sent } = await dies(f, "pr");
      f.time.value += 5 * MINUTE;
      await f.probe("pr", "reconciling");
      show();
      if (!f.store.grant) expect.unreachable();
      const { scope } = f.store.grant.state;
      if (change === "void") f.store.grant.state = { tag: "voided", scope, cause: "revoked" };
      else f.store.source.headRevision = old;
      if ((await f.dispatch(f.request("pr"))).receiptState !== "denied") expect.unreachable();
      if (f.sends.length !== sent) expect.unreachable();
    }
  });

  // A process can sleep before the call. When it wakes, its absence may already count as proof.
  it("a sender that was held up for over a minute sends nothing", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    f.store.afterCommit = async () => {
      f.store.afterCommit = async () => {
        f.time.value += MINUTE + 1;
      };
    };
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
    expect(uses(f)).toBe("reserved");
  });

  // An old sender must take neither the turn nor the use of the attempt that replaced it.
  it("a sender that wakes during the next attempt leaves that attempt alone", async () => {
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
    if ((await f.dispatch(f.request("pr"))).receiptState !== "uncertain") expect.unreachable();
    expect(uses(f)).toBe("reserved");
    answered.resolve();
    if ((await next)?.receiptState !== "observed") expect.unreachable();
    if (f.sends.length !== 2) expect.unreachable();
    expect(uses(f)).toBe("consumed");
  });

  // Three crashes in a row are no accident. The owner decides, knowing that nothing was sent.
  it("the third proved absence goes to the owner", async () => {
    const f = fixture();
    await dies(f, "pr");
    for (const left of [2, 1, 0]) {
      f.time.value += 5 * MINUTE;
      await f.probe("pr", "reconciling");
      expect(uses(f)).toBe("released");
      expect(receiptOf(f, "pr")).toBe(left ? "proposed" : "needs_owner");
      if (!left) break;
      f.store.afterCommit = () => Promise.reject(new Error("killed"));
      await expect(f.dispatch(f.request("pr"))).rejects.toThrow(/killed/);
    }
    if (f.sends.length !== 1) expect.unreachable();
  });

  // Why: an earlier merge can land after its absence was proved. The owner must not read that nothing was merged, only
  // because the settings changed or the item was paused meanwhile.
  it("a merge that landed late is found, whatever became of the right to merge", async () => {
    const changes = [{ policyRevision: "next" }, { revocationClear: false }, { access: "acl_deny" }, "refused"];
    for (const change of changes) {
      const f = fixture();
      const { show, sent } = await dies(f, "merge");
      f.time.value += 5 * MINUTE;
      await f.probe("merge", "reconciling");
      expect(receiptOf(f, "merge")).toBe("proposed");
      expect(readShipment(f.store.op).mergeTried, "the merge can still land").toBe(true);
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
      expect([receiptState, recoveryRef]).toStrictEqual(["uncertain", undefined]);
      // Nothing is sent without the right to it.
      if (f.sends.length !== sent) expect.unreachable();
      const found = await f.probe("merge", "reconciling");
      if (!("variant" in found && found.variant === "present_matching")) expect.unreachable();
      const { operationId } = f.store.op;
      const by = { variant: "probe", probeEvidenceRef: found.evidenceRef, reconcileAttempt: 1 } as const;
      await f.api["effect.reconcile.v1"]({ ...by, operationId, stepId: "merge", scope: f.proposal.scope });
      expect(receiptOf(f, "merge")).toBe("verified");
      expect(uses(f)).toBe("consumed");
    }
  });
});
