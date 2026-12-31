import { afterEach, describe, expect, it, jest } from "bun:test";
import { approvalScopeDigest, digest, type JsonValue, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import {
  type ChecksSummary,
  type CodeHostLiveFacts,
  type CodeHostResult,
  host_unreadable,
  judgeChecks,
  type QueueStatus,
} from "@acharapakha/factory-ports/code-host";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import { closeForJoin, readFailedMerge, readShipment, recoverShipment } from "../src/activities/index.ts";
import { readChange, readChecks, readFailedCheck } from "../src/api/index.ts";
import { base, fixture, head, merged, old } from "./fakes.ts";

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
const red = ["denied", "ci_failed:test"];
const redTarget = {
  ok: true,
  value: { headSha: base, overall: "failed", entries: [{ ...passedCheck("test"), conclusion: "failure" }] },
} as const;

const proofRequest = (operationId: string, dispatchAttemptId: string) => ({
  projectId: "project",
  itemId: "item",
  traversalId: "pass",
  operationId,
  approvalId: "approval",
  dispatchAttemptId,
});

const unknown = { status: "unknown", reason: "upstream_error" } as const;

async function movedAfterPush(earlierAttempt = false) {
  const f = fixture();
  await f.ready();
  if (earlierAttempt) {
    const push = f.host.pushBranch;
    f.host.pushBranch = async () => {
      throw new Error("lost");
    };
    if ((await f.dispatch(f.request())).receiptState !== "uncertain") expect.unreachable();
    const show = f.hide();
    f.time.value += 5 * 60_000;
    expect(await f.probe("push", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
    show();
    f.host.pushBranch = push;
  }
  await f.send("push");
  await f.send("pr");
  f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
  const denial = f.request("merge");
  if ((await f.dispatch(denial)).recoveryRef !== "base_moved") expect.unreachable();
  const { projectId, itemId, traversalId } = denial.scope;
  if (!(itemId && traversalId && denial.approval)) expect.unreachable();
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

/** A merge after its publication is the only step of its operation. */
async function mergeAlone() {
  const f = fixture(true);
  const merge = f.proposal.steps.pop();
  if (!merge) expect.unreachable();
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
  const readTarget = f.host.readQueue;
  f.host.readQueue = async (input) => {
    const read = await readTarget(input);
    if (!read.ok) return read;
    if (f.store.op.viaQueue === undefined) calls.push(read.value.pr.baseRef);
    return { ok: true, value: { ...read.value, enabled: true, current } };
  };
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
    notQueued() {
      current = { ...facts, status: "not_queued" };
    },
    merged() {
      current = { ...facts, status: "merged", mergeCommitSha: merged };
    },
    remove(reason: string, tested?: string) {
      current = removed(reason, tested);
    },
  };
}

const sweep = (f: Awaited<ReturnType<typeof atQueue>>) =>
  recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId);

describe("broker", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  // A slow lock or push must not look like a lost worker, even when the host gives no progress reports.
  it("dispatch keeps heartbeating through a slow reservation and push and stops on return", async () => {
    const f = fixture();
    await f.ready();
    const activity = new MockActivityEnvironment(
      { heartbeatTimeoutMs: 30_000, startToCloseTimeoutMs: 60_000 },
      { logger: temporalLog },
    );
    jest.useFakeTimers();
    let beats = 0;
    activity.on("heartbeat", () => beats++);
    function wait() {
      const before = beats;
      jest.advanceTimersByTime(14_000);
      if (!(beats > before)) expect.unreachable();
    }
    f.store.afterCommit = async () => {
      if (!(beats > 0)) expect.unreachable();
      wait();
    };
    const push = f.host.pushBranch;
    f.host.pushBranch = async (input) => {
      for (let i = 0; i < 3; i++) wait();
      return push(input);
    };
    if ((await activity.run(f.dispatch, f.request())).receiptState !== "observed") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
    const finished = beats;
    jest.advanceTimersByTime(30_000);
    if (beats !== finished) expect.unreachable();
  });

  it("a dispatch scheduled before heartbeat timeouts sends no heartbeat", async () => {
    const f = fixture();
    await f.ready();
    const activity = new MockActivityEnvironment({}, { logger: temporalLog });
    let beats = 0;
    activity.on("heartbeat", () => beats++);
    if ((await activity.run(f.dispatch, f.request())).receiptState !== "observed") expect.unreachable();
    if (beats !== 0) expect.unreachable();
  });

  // A single owner decision must cover the exact rendered change through a verified merge.
  it("push, open, wait, merge and verify with one invocation per step", async () => {
    const f = fixture();
    await f.ready();
    const { store, reads, sends, remote } = f;
    if (reads.length !== 3) expect.unreachable();
    expect(store.op.steps.at(-1)?.facts.conditions).toStrictEqual([
      { variant: "base_precondition", parameters: { base } },
      { variant: "ci_green", parameters: { head } },
    ]);
    if (store.op.steps.at(-1)?.facts.headIncludesBase !== true) expect.unreachable();
    if (sends.length !== 0) expect.unreachable();
    await f.send("push");
    await f.send("pr");
    expect(sends[0]).toStrictEqual({
      repo: store.source.repo,
      branch: "factory/item",
      headSha: head,
      expectedOldSha: null,
      mirrorPath: "/checked/mirror",
    });
    if (!(sends[1] && "operationId" in sends[1])) expect.unreachable();
    expect(sends[1].operationId).toBe(store.op.operationId);
    if (sends[1].body !== "Rendered Body") expect.unreachable();
    remote.ci = "pending";
    const wait = f.request("merge");
    if ((await f.dispatch(wait)).receiptState !== "proposed") expect.unreachable();
    expect<unknown>(sends.length).toBe(2);
    if (store.grant?.rows.length !== 2) expect.unreachable();
    remote.ci = "green";
    if ((await f.dispatch(wait)).receiptState !== "proposed") expect.unreachable();
    await f.send("merge");
    expect(sends[2]).toStrictEqual({
      repo: store.source.repo,
      prNumber: 7,
      expectedHeadSha: head,
      headRef: "factory/item",
      mergeMethod: "merge",
    });
    expect<unknown>(reads.length).toBe(5);
    if (
      !reads
        .slice(0, 3)
        .every(
          (r) => r.pushedCommitTree?.mirrorPath === "/checked/mirror" && r.headSha === head && r.baseBranch === "main",
        )
    )
      expect.unreachable();
    expect(f.reservations).toStrictEqual(["reserved", "reserved", "reserved"]);
    expect(store.grant?.rows.map((r) => r.state)).toStrictEqual(["consumed", "consumed", "consumed"]);
    if (store.grant?.state.tag !== "consumed") expect.unreachable();
    if (store.op.plan.tag !== "complete") expect.unreachable();
    await expect(f.propose()).rejects.toThrow(/operation_already_started/);
  });

  // Updating an open PR must protect both the old branch tip and the previous PR text.
  it("a second pass updates the numbered PR under its previous digest", async () => {
    const f = fixture(true);
    const previous = f.remote.bodyDigest;
    await f.ready();
    f.host.openPr = async () => {
      throw new Error("must update the previous PR");
    };
    await f.send("push");
    f.remote.prHead = old;
    expect(await f.dispatch(f.request("pr"))).toMatchObject({
      receiptState: "proposed",
      recoveryRef: "host_unreadable",
    });
    if (f.store.grant?.state.tag !== "approved") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
    f.remote.prHead = head;
    await f.send("pr");
    const [push, pr] = f.sends;
    if (!(push && "expectedOldSha" in push && push.expectedOldSha === old)) expect.unreachable();
    if (
      !(
        pr &&
        "expectedPreviousRepresentationDigest" in pr &&
        pr.prNumber === 7 &&
        pr.expectedPreviousRepresentationDigest === previous
      )
    )
      expect.unreachable();
    if (f.store.op.verifiedPrNumber !== 7) expect.unreachable();
  });

  it("a moved branch ends the update with the host's reason", async () => {
    const f = fixture(true);
    await f.ready();
    await f.send("push");
    f.host.updatePr = async () => ({
      ok: false,
      error: { kind: "precondition_failed", reason: "head_sha_moved", expected: head, actual: old, notSent: true },
    });
    expect(await f.dispatch(f.request("pr"))).toMatchObject({
      receiptState: "denied",
      recoveryRef: "operation_refused:head_sha_moved",
    });
  });

  // A change since the failed check must not become the text a new approval lets the worker overwrite.
  it("every observation of the returned pull request must still match when proposing its update", async () => {
    for (const action of ["git_push", "update_pr", "merge"]) {
      const f = fixture(true);
      const read = f.host.liveFacts;
      f.host.liveFacts = async (target) => {
        const result = await read(target);
        if (target.effectClass !== action) return result;
        if (!(result.ok && result.value.pr_state.status === "known")) expect.unreachable();
        const pr = { ...result.value.pr_state.pr, representationDigest: digest("edited") };
        return { ok: true, value: { ...result.value, pr_state: { status: "known", pr } } };
      };
      await expect(f.propose()).rejects.toThrow(/pr_representation_changed/);
      if (f.store.operation !== null) expect.unreachable();
    }
  });

  // Neither the old branch tip nor the previous text can be learned from the pull request being replaced.
  it("an update needs both the recorded lease and a valid previous digest", async () => {
    for (const missing of ["lease", "digest", "malformed", "no PR"]) {
      const f = fixture(missing !== "no PR");
      const { source } = f.store;
      if (missing === "lease") source.expectedOldRevision = null;
      if (missing === "digest") delete source.expectedPreviousRepresentationDigest;
      if (missing === "malformed") source.expectedPreviousRepresentationDigest = "sha256:bad";
      if (missing === "no PR") source.expectedPreviousRepresentationDigest = f.remote.bodyDigest;
      await expect(f.propose(), missing).rejects.toThrow(/invalid_target/);
      if (f.store.operation !== null) expect.unreachable();
    }
  });

  it("a draft stops the proposal and update of a returned pull request", async () => {
    const draft = fixture(true);
    draft.remote.draft = true;
    await expect(draft.propose()).rejects.toThrow(/pr_representation_changed/);
    const f = fixture(true);
    await f.ready();
    await f.send("push");
    f.remote.draft = true;
    if ((await f.dispatch(f.request("pr"))).receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
  });

  // A command replay must refresh facts without allowing a change of intent or a second operation.
  it("proposal replay refreshes only the planned facts and rejects conflicting keys", async () => {
    const f = fixture();
    const first = await f.propose();
    f.remote.ci = "failed";
    expect(await f.propose()).toStrictEqual(first);
    if (f.store.op.steps.at(-1)?.facts.checks?.status !== "red") expect.unreachable();
    for (const change of [{ inputDigest: digest("different") }, { operationKey: "other" }, { effectClass: "other" }])
      await expect(f.api["effect.propose.v1"]({ ...f.proposal, ...change })).rejects.toThrow(/idempotency_conflict/);
    if (f.reads.length !== 6) expect.unreachable();
  });

  it("a local classification by the caller never narrows the repository's reach", async () => {
    const f = fixture();
    const receipt = await f.propose();
    expect(receipt.permittedNextSteps).toStrictEqual(["assess_gate"]);
    for (const { destination, facts } of f.store.op.steps) {
      if (destination.reach !== "outside") expect.unreachable();
      if (destination.triggersExecutor !== "unknown") expect.unreachable();
      expect(facts.audience).toBe(digest(["outside", "connector", "org", "repo"]));
    }
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });

  // Unlisted repositories and unsafe branches must fail before contacting even a read endpoint.
  it("repository allowlist, checked mirror and base branch are mandatory", async () => {
    for (const [code, change] of [
      ["repository_not_allowed", { repo: { owner: "org", name: "other" } }],
      ["base_branch_push", { branch: "main" }],
      ["base_branch_push", { baseBranch: "factory/item" }],
      ["mirror_not_on_host", { mirror: null }],
      ["mirror_not_on_host", { mirror: { path: "/mirror", headSha: old } }],
    ] as const) {
      const f = fixture();
      Object.assign(f.store.source, change);
      await expect(f.propose()).rejects.toThrow(new RegExp(code));
      expect(f.reads).toStrictEqual([]);
    }
    const f = fixture();
    await f.ready();
    f.store.source.mirror = null;
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.store.op.attempts[0]?.reason !== "mirror_not_on_host") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });

  // A valid digest for another scope must not authorize this step or any extra use.
  it("push approval is refused for merge, another ref, and a second invocation", async () => {
    const f = fixture();
    await f.ready();
    const wrong = fixture();
    await wrong.ready();
    const request = wrong.request();
    await wrong.send("push");
    await wrong.send("pr");
    if ((await wrong.dispatch({ ...request, stepId: "merge" })).receiptState !== "denied") expect.unreachable();
    if (wrong.sends.length !== 2) expect.unreachable();
    if (wrong.store.op.attempts.at(-1)?.reason !== "scope_mismatch") expect.unreachable();
    const grant = f.store.approve();
    const { scopeDigest, ...scope } = grant.state.scope;
    const entry = scope.steps[0];
    if (!entry) expect.unreachable();
    const { stepScopeDigest: prior, ...fields } = entry;
    fields.targetRef = { ...fields.targetRef, object: "other" };
    scope.steps[0] = { ...fields, stepScopeDigest: stepScopeDigest(fields) };
    grant.state = { tag: "approved", scope: { ...scope, scopeDigest: approvalScopeDigest(scope) } };
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.store.op.attempts.at(-1)?.reason !== "scope_mismatch") expect.unreachable();
    f.store.approve();
    await f.send("push");
    const reads = f.reads.length;
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.reads.length !== reads) expect.unreachable();
    if (f.store.op.attempts.at(-1)?.reason !== "at_limit") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
  });

  // A reservation in another transaction counts before a receipt exists.
  it("reserved and consumed rows both exhaust the scope", async () => {
    for (const state of ["reserved", "consumed"] as const) {
      const f = fixture();
      await f.ready();
      const req = f.request();
      if (!(req.approval && f.store.grant)) expect.unreachable();
      f.store.grant.rows.push({ ...req.approval, state });
      if ((await f.dispatch(req)).receiptState !== "denied") expect.unreachable();
      if (f.store.op.attempts.at(-1)?.reason !== "at_limit") expect.unreachable();
      if (f.sends.length !== 0) expect.unreachable();
    }
  });

  // Withdrawal, cancellation, stale identity and policy changes must win before reservation.
  it("live authority is required under the lock", async () => {
    for (const problem of ["withdrawn", "pending", "policy", "fence", "acl", "revoked", "ineligible"]) {
      const f = fixture();
      await f.ready();
      const { store } = f;
      const grant = store.grant;
      if (!grant) expect.unreachable();
      const { scope } = grant.state;
      if (problem === "withdrawn") grant.state = { tag: "voided", cause: "revoked", scope };
      if (problem === "pending") grant.state = { tag: "pending", scope };
      if (problem === "fence") store.access.identity = "fence_stale";
      if (problem === "policy") store.access.policyRevision = "next";
      if (problem === "acl") store.access.access = "acl_deny";
      if (problem === "revoked") store.access.revocationClear = false;
      if (problem === "ineligible") store.access.approverEligible = false;
      const { receiptState, recoveryRef } = await f.dispatch(f.request());
      expect(receiptState, problem).toBe("denied");
      // Only these are asked again: nothing was sent, and the operation is still whole.
      const again = problem === "withdrawn" || problem === "ineligible";
      expect(recoveryRef === "approval_withdrawn", problem).toBe(again);
      if (problem === "ineligible") {
        expect(store.grant?.state).toMatchObject({ tag: "voided", cause: "policy_tightened" });
        if (store.op.plan.tag !== "planned") expect.unreachable();
      }
      expect(f.sends.length, problem).toBe(0);
      expect(store.grant?.rows).toStrictEqual([]);
      if (problem === "revoked") if (store.op.attempts.at(-1)?.check?.revocationClear !== false) expect.unreachable();
      if (problem === "fence") if (store.op.attempts.at(-1)?.reason !== "attempt_superseded") expect.unreachable();
      if (problem === "policy") if (store.grant?.state.tag !== "voided") expect.unreachable();
    }
  });

  it("an approver who no longer counts is found before the first push also while the code host can't be read", async () => {
    const f = fixture();
    await f.ready();
    f.store.access.approverEligible = false;
    f.store.unreadable = new host_unreadable("down");
    const { receiptState, recoveryRef } = await f.dispatch(f.request());
    expect([receiptState, recoveryRef]).toStrictEqual(["denied", "approval_withdrawn"]);
    expect(f.store.grant?.state).toMatchObject({ tag: "voided", cause: "policy_tightened" });
    if (f.store.op.plan.tag !== "planned") expect.unreachable();
  });

  // Scope and dependency checks keep out-of-order and cross-item attempts from consuming authority.
  it("no PR before a verified push and no dispatch for a foreign item", async () => {
    const f = fixture();
    await f.ready();
    const req = f.request();
    await expect(f.dispatch({ ...req, scope: { ...req.scope, traversalId: "other" } })).rejects.toThrow(
      /scope_mismatch/,
    );
    await expect(f.dispatch({ ...req, operationKey: "other" })).rejects.toThrow(/scope_mismatch/);
    await expect(f.dispatch(f.request("pr"))).rejects.toThrow(/dependencies_not_verified/);
    if (f.store.grant?.state.tag !== "approved") expect.unreachable();
    if (f.reads.length !== 3) expect.unreachable();
    expect(f.store.grant?.rows).toStrictEqual([]);
    if (f.sends.length !== 0) expect.unreachable();
  });

  // The owner reviewed specific bytes, repository, provenance and revisions.
  it("drift voids the decision and records the notification without a send", async () => {
    for (const field of ["body", "target", "repository", "provenance", "binding"]) {
      const f = fixture();
      await f.ready();
      const { source, grant } = f.store;
      if (!grant) expect.unreachable();
      if (field === "body") source.body = "Changed";
      if (field === "target") source.headRevision = old;
      if (field === "provenance") source.provenanceDigest = digest("other");
      if (field === "repository") source.repo = { ...source.repo, name: "other" };
      if (field === "binding") grant.bindingDigest = digest("changed");
      expect((await f.dispatch(f.request())).receiptState, field).toBe("denied");
      expect(f.store.grant?.state.tag, field).toBe("voided");
      if (f.store.grant?.notifications[0]?.event !== "approval_voided") expect.unreachable();
      expect(f.sends.length, field).toBe(0);
    }
  });

  // Right after the pull request was opened, the host knows no check yet. A refusal would be final, and a merge unchecked.
  it("a merge waits while no check is registered and says so", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    f.remote.ci = "none";
    const request = f.request("merge");
    const waiting = await f.dispatch(request);
    expect(waiting).toMatchObject({ receiptState: "proposed", recoveryRef: "ci_never_started" });
    if (f.sends.length !== 2) expect.unreachable();
    f.remote.ci = "green";
    expect(await f.dispatch(request)).toStrictEqual(waiting);
    await f.send("merge");
  });

  // The connector judges the checks. The owner must learn what a merge waited for in vain.
  it("a merge waits for its checks and passes on what for", async () => {
    for (const [checks, recoveryRef] of [
      [{ overall: "pending", awaited: "ci_check_missing:ci-ok" }, "ci_check_missing:ci-ok"],
      [{ overall: "pending" }, undefined],
    ] as const) {
      const f = await atMerge(["test", "late"]);
      f.remote.facts.checks_on_head = checksOf(checks);
      const before = f.reads.length;
      const calls: unknown[] = [];
      const { getChecks } = f.host;
      f.host.getChecks = async (...args) => {
        calls.push(args);
        return getChecks(...args);
      };
      const waiting = await f.dispatch(f.request("merge"));
      if (waiting.receiptState !== "proposed") expect.unreachable();
      if (waiting.recoveryRef !== recoveryRef) expect.unreachable();
      expect(calls).toStrictEqual([[f.store.source.repo, head, ["test", "late"], "main"]]);
      expect(f.reads.length).toBe(before + 1);
      if (f.sends.length !== 2) expect.unreachable();
      delete f.remote.facts.checks_on_head;
      await f.send("merge");
    }
  });

  for (const held of [false, true]) {
    it(`stops reporting green when a later poll sees pending checks${held ? " with approval held" : ""}`, async () => {
      const f = await atMerge();
      const ask = mergeAsker(f);
      f.store.otherWrite = true;
      expect(await ask(0, "green")).toStrictEqual(["proposed", undefined]);
      expect(readChecks(f.store.op)?.overall).toBe("green");
      if (held) Object.assign(f.store.access, { approverEligible: false });
      expect(await ask(1, "pending")).toStrictEqual(["proposed", held ? "approval_held" : undefined]);
      expect(readChecks(f.store.op)).toBeUndefined();
    });
  }

  it("drops earlier green checks when a policy change denies a pending merge poll", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.store.otherWrite = true;
    expect(await ask(0, "green")).toStrictEqual(["proposed", undefined]);
    expect(readChecks(f.store.op)?.overall).toBe("green");
    Object.assign(f.store.access, { policyRevision: "next" });
    expect(await ask(1, "pending")).toStrictEqual(["denied", "policy_changed"]);
    expect(readChecks(f.store.op)).toBeUndefined();
  });

  it("keeps a running rerun pending when a policy change denies the next poll", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.host.rerunFailed = async () => "running";
    expect(await ask(0, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(await ask(1, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    Object.assign(f.store.access, { policyRevision: "next" });
    expect(await ask(2, "failed")).toStrictEqual(["denied", "policy_changed"]);
    expect(readChecks(f.store.op)).toBeUndefined();
  });

  it("keeps a running rerun pending when the approver loses eligibility", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.host.rerunFailed = async () => "running";
    expect(await ask(0, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(await ask(1, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    f.store.access.approverEligible = false;
    expect(await ask(2, "failed")).toStrictEqual(["denied", "ci_failed:test"]);
    expect(readFailedCheck(f.store.op)).toMatchObject({ inQueue: false, names: ["test"], isPublic: false });
    expect(readChecks(f.store.op)).toBeUndefined();
  });

  it("starts the rerun after the head and base settle, and waits for that job to pass", async () => {
    const f = await atMerge([]);
    const ask = mergeAsker(f);
    const calls: unknown[] = [];
    f.host.rerunFailed = async (repo, checks, observeOnly, branch, prNumber) => {
      calls.push([repo, checks.headSha, observeOnly, branch, prNumber]);
      return "running";
    };
    f.remote.baseChecks = redTarget;
    expect(await ask(0, "failed")).toStrictEqual(["proposed", "ci_base_failed"]);
    f.remote.baseChecks = { ok: true, value: { headSha: base, overall: "pending", entries: [] } };
    expect(await ask(1, "failed")).toStrictEqual(["proposed", undefined]);
    expect(calls).toHaveLength(0);
    f.remote.baseChecks = { ok: true, value: { headSha: base, overall: "green", entries: [] } };
    expect(await ask(2, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(calls).toHaveLength(0);
    expect(f.store.op.rerun?.state).toBe("due");
    expect(await ask(3, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(f.store.op.rerun?.state).toBe("sent");
    expect(readChecks(f.store.op)).toBeUndefined();
    expect(await ask(4, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(await ask(5, "pending")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(readChecks(f.store.op)).toBeUndefined();
    expect(calls).toStrictEqual([
      [f.store.source.repo, head, false, f.store.source.branch, 7],
      [f.store.source.repo, head, true, f.store.source.branch, 7],
    ]);
    const other = passedCheck("other");
    for (const entries of [[other], [other, { ...passedCheck("test"), conclusion: "skipped" }]] as const) {
      f.remote.facts.checks_on_head = checksOf({ entries });
      expect(await ask(6, "green")).toStrictEqual(["proposed", "ci_check_missing:test"]);
    }
    delete f.remote.facts.checks_on_head;
    await f.send("merge");
    expect(readChecks(f.store.op)?.overall).toBe("green");
  });

  it("an old wait for a manual rerun still gets one real rerun", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    const calls: unknown[] = [];
    f.host.rerunFailed = async (_, __, observeOnly) => {
      calls.push(observeOnly);
      return "running";
    };
    await ask(0, "failed");
    delete f.store.op.rerun; // A stored wait, even with a final check, proves no rerun.
    expect(await ask(1, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(calls).toHaveLength(0);
    expect(await ask(2, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
    expect(calls).toStrictEqual([false]);
  });

  it("a required check skipped on a red head must itself pass, even after losing the rerun reply", async () => {
    const f = await atMerge();
    const own = { ...passedCheck("test"), appId: 7 };
    const skipped = { ...own, conclusion: "skipped" } as const;
    const show = (entries: ChecksSummary["entries"]) => {
      const required = f.store.source.requiredChecks;
      f.remote.facts.checks_on_head = checksOf({
        entries,
        ...judgeChecks({ entries, required, suites: [], settled: true }),
      });
    };
    show([skipped, { ...passedCheck("lint"), conclusion: "failure" }]);
    f.host.rerunFailed = async () => {
      f.store.failCommit = true;
      return "running";
    };
    const ask = mergeAsker(f);
    expect(await ask(0, "failed")).toStrictEqual(["proposed", "ci_failed:test:lint"]);
    await expect(ask(1, "failed")).rejects.toThrow("commit_failed");
    show([{ ...own, appId: 8 }, passedCheck("lint")]);
    expect(await ask(2, "green")).toStrictEqual(["proposed", "ci_check_missing:test"]);
    expect(f.sends).toHaveLength(2);
    show([own, passedCheck("lint")]);
    expect(await ask(3, "green")).toStrictEqual(["observed", undefined]);
  });

  it("does not start jobs for a moved pull request or after the CI deadline", async () => {
    for (const moved of [true, false]) {
      const f = await atMerge();
      let calls = 0;
      f.host.rerunFailed = async () => {
        calls++;
        return "running";
      };
      expect(await mergeAsker(f)(0, "failed")).toStrictEqual(["proposed", "ci_failed:test"]);
      if (moved) f.remote.prHead = old;
      else f.store.waitsUntil = new Date(f.time.value).toISOString();
      expect((await mergeAsker(f)(0, "failed"))[0]).toBe(moved ? "denied" : "proposed");
      expect(calls).toBe(0);
    }
  });

  // A failed summary can still include a pending status. Only the complete result goes back to the writer.
  it("waits for the last check and denies the merge as soon as it finishes", async () => {
    const failed = { ...passedCheck("test"), conclusion: "failure" } as const;
    const other = passedCheck("other");
    const f = await atMerge();
    const ask = mergeAsker(f);
    for (const open of [
      { ...other, status: "in_progress", conclusion: null },
      { ...other, conclusion: "pending" },
    ] as const) {
      f.remote.facts.checks_on_head = checksOf({
        overall: "failed",
        entries: [failed, open],
        awaited: "ci_failed:test",
      });
      expect(await ask(0, "failed")).toStrictEqual(["proposed", undefined]);
    }
    delete f.remote.facts.checks_on_head;
    expect(await ask(0, "failed")).toStrictEqual(red);
    expect(await ask(1, "green")).toStrictEqual(["denied", "approval_outdated"]);
    expect(f.sends).toHaveLength(2);
  });

  it("passes cancellations and timeouts straight to the return diagnosis", async () => {
    for (const conclusion of ["cancelled", "timed_out"] as const) {
      const f = await atMerge();
      const entries = [{ ...passedCheck("test"), conclusion }];
      f.remote.facts.checks_on_head = checksOf({ overall: "failed", entries, awaited: "ci_failed:test" });
      expect(await mergeAsker(f)(0, "failed")).toStrictEqual(red);
    }
  });

  // Why: nobody can repair the target branch in the change, so an approved one must not be thrown away for it. A failure of
  // its own must still go back to the writer, and one failed read of the target decides nothing.
  it("a merge whose failed check also fails on the target waits until the target moves", async () => {
    const failed = { ...passedCheck("test"), conclusion: "failure" } as const;
    const target = (overall: ChecksSummary["overall"], ...entries: ChecksSummary["entries"]) =>
      ({ ok: true, value: { headSha: base, overall, entries } }) as const;
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.remote.baseChecks = target("failed", failed);
    expect(await ask(0, "failed")).toStrictEqual(["proposed", "ci_base_failed"]);
    expect(readChange(f.store.op).wait).toStrictEqual({ step: "proposed", kind: "checks", reason: "ci_base_failed" });
    f.remote.baseChecks = { ok: false, error: { kind: "ambiguous", operation: "read", reason: "down" } };
    expect(await ask(7, "failed")).toStrictEqual(["proposed", "host_unreadable"]);
    // The same check may still fail in a run that failed elsewhere already.
    for (const open of [
      { ...failed, status: "in_progress", conclusion: null },
      { ...failed, conclusion: "pending" },
    ] as const) {
      f.remote.baseChecks = target("failed", { ...failed, name: "lint" }, open);
      expect(await ask(8, "failed")).toStrictEqual(["proposed", undefined]);
    }
    f.remote.baseChecks = target("failed", failed);
    expect(await ask(60, "failed")).toStrictEqual(["proposed", "ci_base_failed"]);
    expect([f.store.grant?.state.tag, f.sends.length]).toStrictEqual(["approved", 2]);
    f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    expect(await ask(61, "failed")).toStrictEqual(["denied", "base_moved"]);
    if (f.sends.length !== 2) expect.unreachable();

    for (const [own, repairsTarget] of [
      [target("green", passedCheck("test"))],
      [target("failed", { ...failed, name: "other" })],
      [target("failed", failed), true], // The repair would wait for itself.
    ] as const) {
      const f = await atMerge(undefined, repairsTarget);
      const ask = mergeAsker(f);
      f.remote.baseChecks = own;
      expect(await ask(0, "failed")).toStrictEqual(red);
    }
  });

  // Why: a repair delivers beside another change, and the host doesn't compare the target when it merges.
  it("a merge waits while another operation has a write out, unless the target has moved", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.store.otherWrite = true;
    expect(await ask(0, "green")).toStrictEqual(["proposed", undefined]);
    f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    expect(await ask(1, "green")).toStrictEqual(["denied", "base_moved"]);
    expect([f.store.grant?.state.tag, f.sends.length]).toStrictEqual(["voided", 2]);
  });

  // Why: an update of the factory holds merges back and waits for checks that run. A failed target has none, so the update
  // would wait for ever.
  it("a merge held back names the failed target, not a check that runs", async () => {
    const f = await atMerge();
    const ask = mergeAsker(f);
    f.remote.baseChecks = redTarget;
    f.store.otherWrite = true;
    for (const minute of [0, 1]) {
      expect(await ask(minute, "failed")).toStrictEqual(["proposed", "ci_base_failed"]);
      expect(readChange(f.store.op).wait).toStrictEqual({ step: "proposed", kind: "checks", reason: "ci_base_failed" });
    }
    expect(f.sends).toHaveLength(2);
  });

  // Why: a list without the failed check looks green. Only the same check's own success shows that the failure is gone.
  it("a failed check that is gone, skipped or replaced by another app's holds the merge back", async () => {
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
      expect(await look(0, "failed", [...before, { ...other, name: "late", conclusion: "pending" }])).toStrictEqual([
        "proposed",
        undefined,
      ]);
      expect(await look(1, "green", after)).toStrictEqual(["proposed", "ci_check_missing:test"]);
      f.store.operation = JSON.parse(JSON.stringify(f.store.op));
      expect(await look(40, "green", after)).toStrictEqual(["proposed", "ci_check_missing:test"]);
      expect([f.sends.length, f.store.grant?.state.tag]).toStrictEqual([2, "approved"]);
      expect(await look(1, "green", [own, own, other])).toStrictEqual(["observed", undefined]);
      if (f.sends.length !== 3) expect.unreachable();
    }
  });

  // Why: while a new suite waits, the checks count as running. A failure that was seen meanwhile must not be forgotten.
  it("a check that failed while others wait has to pass itself", async () => {
    const failed = { ...passedCheck("test"), conclusion: "failure" } as const;
    const running = { ...passedCheck("test"), status: "in_progress", conclusion: null } as const;
    const other = passedCheck("other");
    // Two workflows may name a job alike, and one of them can still run.
    for (const [before, passed] of [
      [[failed, other], 1],
      [[failed, running, other], 2],
    ] as const) {
      const f = await atMerge([]);
      const look = async (minute: number, overall: "pending" | "green", entries: ChecksSummary["entries"]) => {
        f.time.value += minutes(minute);
        f.remote.facts.checks_on_head = checksOf({ overall, entries });
        const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
        return [receiptState, recoveryRef];
      };
      const own = Array.from({ length: passed }, () => passedCheck("test"));
      expect(await look(0, "pending", before)).toStrictEqual(["proposed", undefined]);
      expect(await look(1, "green", [...own.slice(1), other])).toStrictEqual(["proposed", "ci_check_missing:test"]);
      expect(await look(1, "green", [...own, other])).toStrictEqual(["observed", undefined]);
    }
  });

  // Why: without a reason, the owner is told that the code host refused, and looks for the cause in the wrong place.
  it("a merge that the broker denies itself says why", async () => {
    type Fixture = Awaited<ReturnType<typeof atMerge>>;
    const cases: Record<string, readonly [string, (f: Fixture) => void]> = {
      paused: ["access_withdrawn", ({ store }) => Object.assign(store.access, { revocationClear: false })],
      "a stale caller": ["access_withdrawn", ({ store }) => Object.assign(store.access, { identity: "fence_stale" })],
      forbidden: ["access_withdrawn", ({ store }) => Object.assign(store.access, { access: "acl_deny" })],
      "new settings": ["policy_changed", ({ store }) => Object.assign(store.access, { policyRevision: "next" })],
      "a withdrawn approval": [
        "approval_outdated",
        ({ store }) => {
          if (!store.grant) expect.unreachable();
          store.grant.state = { tag: "voided", cause: "revoked", scope: store.grant.state.scope };
        },
      ],
      "another text": ["approval_outdated", ({ store }) => Object.assign(store.source, { body: "Changed" })],
    };
    for (const [name, [reason, change]] of Object.entries(cases)) {
      const f = await atMerge();
      change(f);
      const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
      expect([receiptState, recoveryRef], name).toStrictEqual(["denied", reason]);
      expect(f.sends.length, name).toBe(2);
    }
  });

  // Why: a finished ticket must not end because a program's approval stopped counting. The merge waits, sends nothing, and
  // goes on under the same approval once it counts again.
  it("a merge whose approver no longer counts is held until they do", async () => {
    const f = await atMerge();
    Object.assign(f.store.access, { approverEligible: false });
    const held = f.request("merge");
    const sizes = new Set<number>();
    for (let ask = 0; ask < 48; ask += 1) {
      // A code host that can't be read meanwhile doesn't turn it into a wait that ends.
      if (ask === 20) f.store.unreadable = new host_unreadable("down");
      if (ask === 30) delete f.store.unreadable;
      const { receiptState, recoveryRef } = await f.dispatch(held);
      expect([receiptState, recoveryRef]).toStrictEqual(["proposed", "approval_held"]);
      expect(readChange(f.store.op).wait).toStrictEqual({ step: "proposed", kind: "approval" });
      if (ask < 20 || ask >= 30) sizes.add(JSON.stringify(f.store.op).length);
    }
    expect(sizes.size, "the stored operation doesn't grow").toBe(1);
    if (f.store.grant?.state.tag !== "approved") expect.unreachable();
    if (f.sends.length !== 2) expect.unreachable();
    Object.assign(f.store.access, { approverEligible: true });
    // The held attempt only says that the hold is over. A new one sends.
    const over = await f.dispatch(held);
    expect([over.receiptState, over.recoveryRef]).toStrictEqual(["proposed", undefined]);
    expect(await f.dispatch(held)).toStrictEqual(over);
    if (f.sends.length !== 2) expect.unreachable();
    if ((await f.dispatch(f.request("merge"))).receiptState !== "observed") expect.unreachable();
    expect<unknown>(f.sends.length).toBe(3);
  });

  // Why: a change that is ruled out while its approver is missing must not be merged later under the same approval, only
  // because it was put back in the meantime. The hold must not hide a failure that the agent can repair either.
  it("a hold still ends for what rules the change out, and putting it back doesn't revive the approval", async () => {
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
      expect((await f.dispatch(held)).recoveryRef, name).toBe("approval_held");
      change(f);
      const { receiptState, recoveryRef } = await f.dispatch(held);
      expect([receiptState, recoveryRef], name).toStrictEqual(["denied", reason]);
      expect(f.store.grant?.state.tag, name).toBe("voided");
      undo(f);
      f.store.access.approverEligible = true;
      expect((await f.dispatch(f.request("merge"))).receiptState, name).toBe("denied");
      expect(f.sends.length, name).toBe(2);
    }
    const f = await atMerge();
    f.store.access.approverEligible = false;
    const held = f.request("merge");
    if ((await f.dispatch(held)).recoveryRef !== "approval_held") expect.unreachable();
    f.remote.ci = "failed";
    expect((await f.dispatch(held)).recoveryRef).toStrictEqual("ci_failed:test");
  });

  // Why: the answer to a merge can get lost, and the merge can still land while its approval is held. It is done then, so it
  // must be adopted, although its checks are red by now. The held attempt itself may not reserve.
  it("a merge that lands late during a hold is adopted by a new attempt", async () => {
    const f = await atMerge();
    const { mergePr, liveFacts } = f.host;
    f.host.mergePr = async () => {
      throw new Error("lost");
    };
    if ((await f.dispatch(f.request("merge"))).receiptState !== "uncertain") expect.unreachable();
    const show = f.hide();
    f.time.value += minutes(5);
    expect(await f.probe("merge", "reconciling")).toMatchObject({ variant: "absent", authoritative: true });
    show();
    f.host.mergePr = mergePr;
    f.store.access.approverEligible = false;
    const held = f.request("merge");
    if ((await f.dispatch(held)).recoveryRef !== "approval_held") expect.unreachable();
    f.remote.ci = "failed";
    f.host.liveFacts = async (target) => {
      const read = await liveFacts(target);
      if (!(read.ok && read.value.pr_state.status === "known")) expect.unreachable();
      const pr = { ...read.value.pr_state.pr, state: "closed", merged: true } as const;
      return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
    };
    const over = await f.dispatch(held);
    expect([over.receiptState, over.recoveryRef]).toStrictEqual(["proposed", undefined]);
    // Its answer leads to the probe, which proves the merge.
    if ((await f.dispatch(f.request("merge"))).receiptState !== "uncertain") expect.unreachable();
    expect(await f.probe("merge", "reconciling")).toMatchObject({ variant: "present_matching" });
  });

  // The writing pass needs the exact check identity. A waiting answer, even with the same reason, proves nothing.
  it("only the final denial proves which checks failed on the approved pull request", async () => {
    const f = await atMerge();
    const waiting = f.request("merge");
    f.remote.ci = "pending";
    await f.dispatch(waiting);
    const request = f.request("merge");
    const { checks } = checksOf({
      overall: "failed",
      entries: [{ ...passedCheck("test / unit"), checkRunId: 12, suiteId: 23, appId: 34, conclusion: "failure" }],
      failedSuites: [{ id: 23, conclusion: "failure" }],
    });
    // A rerun during the target diagnosis must not replace the job whose log the writer needs.
    const { getChecks } = f.host;
    f.host.getChecks = async (repo, sha, required) =>
      sha === head ? { ok: true, value: checks } : getChecks(repo, sha, required);
    f.remote.ci = "green";
    if ((await f.dispatch(request)).receiptState !== "denied") expect.unreachable();
    const key = proofRequest(request.operationId, request.dispatchAttemptId);
    const { op } = f.store;
    expect(readFailedMerge(op, key)).toStrictEqual({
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
    if (f.store.grant?.rows.length !== 2) expect.unreachable();
    expect(readFailedMerge(op, { ...key, dispatchAttemptId: waiting.dispatchAttemptId })).toBe(null);
    for (const field of Object.keys(key)) expect(readFailedMerge(op, { ...key, [field]: "other" }), field).toBe(null);
    // A second ask after the end is denied too, but did not end the operation.
    const again = f.request("merge");
    await f.dispatch(again);
    expect(readFailedMerge(f.store.op, proofRequest(again.operationId, again.dispatchAttemptId))).toBe(null);
    if (!readFailedMerge(f.store.op, key)) expect.unreachable();
    expect(readFailedMerge({ ...op, verifiedPrNumber: 8 }, key)).toBe(null);
    expect(readFailedMerge({ ...op, source: { ...op.source, baseRevision: old } }, key)).toBe(null);
    expect(readFailedMerge({ ...op, plan: { ...op.plan, tag: "needs_owner" } }, key)).toBe(null);
    const late = structuredClone(op);
    const prior = late.attempts.find((a) => a.request.dispatchAttemptId === waiting.dispatchAttemptId);
    if (!prior) expect.unreachable();
    Object.assign(prior, { receipt: { prNumber: 7, mergeCommitSha: old } });
    expect(readFailedMerge(late, key)).toBe(null);
    for (const [field, value] of Object.entries({
      state: "closed",
      merged: true,
      draft: true,
      headSha: old,
      operationKey: "other",
    })) {
      await (() => {
        const copy = structuredClone(op);
        const attempt = copy.attempts.at(-1);
        if (!(attempt?.check && attempt.snapshot)) expect.unreachable();
        const { check, snapshot } = attempt;
        const pull = snapshot.live?.pr_state;
        if (!(pull?.status === "known" && snapshot.facts.checks)) expect.unreachable();
        Object.assign(field === "operationKey" ? check : pull.pr, { [field]: value });
        // Keep the evidence consistent so only the wrong field can invalidate the proof.
        const factsRevision = digest([copy.proposal.operationKey, request.stepId, snapshot.live as JsonValue]);
        snapshot.facts.checks.evidenceRef = factsRevision;
        check.destination.factsRevision = factsRevision;
        expect(readFailedMerge(copy, key)).toBe(null);
      })();
    }
    for (const step of op.plan.steps) {
      const steps = op.plan.steps.map((s) => (s === step ? { ...s, receipt: { ...s.receipt, tag: "uncertain" } } : s));
      expect(readFailedMerge({ ...op, plan: { ...op.plan, steps } }, key)).toBe(null);
    }
  });

  it("a refusal ends the merge once, even when the checks change", async () => {
    const f = await atMerge();
    const before = f.reads.length;
    let calls = 0;
    f.host.mergePr = async () => {
      calls++;
      f.remote.ci = "failed";
      return {
        ok: false,
        error: { kind: "precondition_failed", reason: "host_refused_merge", expected: "green", actual: "changed" },
      };
    };
    const request = f.request("merge");
    const answer = await f.dispatch(request);
    expect(answer).toMatchObject({
      receiptState: "denied",
      recoveryRef: "operation_refused:host_refused_merge",
    });
    expect(await f.dispatch(request)).toStrictEqual(answer);
    if (f.store.op.attempts.at(-1)?.refusal?.reason !== "host_refused_merge") expect.unreachable();
    expect(f.reads.length).toBe(before + 1);
    if (calls !== 1) expect.unreachable();
  });

  // Why: an ask can lie in the queue while the worker is off. The owner was told that nothing is merged after that time.
  it("a step whose time is over isn't sent, and may be asked for again", async () => {
    const f = await atMerge();
    const end = f.time.value + minutes(10);
    f.store.waitsUntil = new Date(end).toISOString();
    const ask = async (minute: number, ci: typeof f.remote.ci = "green") => {
      f.time.value = end + minutes(minute);
      f.remote.ci = ci;
      const { receiptState, recoveryRef } = await f.dispatch(f.request("merge"));
      return [receiptState, recoveryRef];
    };
    expect(await ask(0)).toStrictEqual(["proposed", undefined]);
    expect(await ask(5, "pending")).toStrictEqual(["proposed", undefined]);
    expect([f.sends.length, f.store.grant?.state.tag]).toStrictEqual([2, "approved"]);
    if (f.store.grant?.rows.at(-1)?.state !== "released") expect.unreachable();
    expect(await ask(-1)).toStrictEqual(["observed", undefined]);
    if (f.sends.length !== 3) expect.unreachable();
  });

  // Why: the last look and the call are two moments, and the record between them can take a while.
  it("a step whose time ends while the last look is stored isn't sent", async () => {
    const f = await atMerge();
    f.store.waitsUntil = new Date(f.time.value + 1000).toISOString();
    // The first record is the reservation, the second one the last look.
    f.store.afterCommit = async () => {
      f.store.afterCommit = async () => {
        f.time.value += 1000;
      };
    };
    if ((await f.dispatch(f.request("merge"))).receiptState !== "uncertain") expect.unreachable();
    if (f.sends.length !== 2) expect.unreachable();
  });

  it("a moved or missing target is distinguished from one that cannot be read", async () => {
    const ancestry = { status: "unknown", reason: "ancestry_unverified" } as const;
    const wait = ["proposed", "host_unreadable", "approved"] as const;
    const deny = ["denied", "base_moved", "voided"] as const;
    for (const step of ["push", "merge"]) {
      for (const [base_ref, expected] of [
        [
          { status: "known", state: "present", sha: old },
          step === "push" ? ["denied", "base_moved", "approved"] : deny,
        ],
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
        expect([step, answer.receiptState, answer.recoveryRef]).toStrictEqual([step, state, reason]);
        expect(await f.dispatch(request)).toStrictEqual(answer);
        if (step === "push") expect(f.store.grant?.rows).toStrictEqual([]);
        if (f.store.grant?.state.tag !== approval) expect.unreachable();
        if (f.store.grant?.state.tag === "voided")
          if (f.store.grant.state.cause !== "target_changed") expect.unreachable();
        if (f.sends.length !== length) expect.unreachable();
      }
    }
  });

  // A busy host says nothing about the target. Taking that for a change would void an approval the owner has given.
  it("a step whose facts can't be read waits under its approval", async () => {
    for (const step of ["push", "merge"]) {
      const facts = step === "push" ? ["base_ref"] : ["headIncludesBase"];
      if (step === "merge") facts.push("pr_state", "checks_on_head");
      for (const fact of ["error", "exception", ...facts]) {
        const f = fixture();
        await f.ready();
        if (step !== "push") await f.send("push");
        if (step === "merge") await f.send("pr");
        const { liveFacts, probeRef } = f.host;
        if (step === "push" && fact === "error")
          f.host.probeRef = async () => ({
            ok: false,
            failure: { code: "timeout", retryable: true, reason: "offline" },
          });
        else if (step === "push" && fact === "exception") f.host.probeRef = () => Promise.reject(new Error("lost"));
        else if (fact === "error")
          f.host.liveFacts = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
        else if (fact === "exception") f.host.liveFacts = () => Promise.reject(new Error("lost"));
        else Object.assign(f.remote.facts, { [fact]: unknown });
        const { length } = f.sends;
        const waiting = await f.dispatch(f.request(step));
        expect(waiting, fact).toMatchObject({ receiptState: "proposed", recoveryRef: "host_unreadable" });
        expect(f.store.grant?.state.tag, fact).toBe("approved");
        if (f.sends.length !== length) expect.unreachable();
        f.host.liveFacts = liveFacts;
        f.host.probeRef = probeRef;
        f.remote.facts = {};
        await f.send(step);
      }
    }
  });

  // Why: the copy of the commits is read again before each step. A failed read says nothing about the change, so the
  // approval has to stay, and the workflow's own limit of two hours has to count.
  it("a step whose commits can't be read waits under its approval, and a withdrawn approval still stops it", async () => {
    for (const step of ["push", "pr", "merge"]) {
      const f = fixture();
      await f.ready();
      if (step !== "push") await f.send("push");
      if (step === "merge") await f.send("pr");
      const { length } = f.sends;
      f.store.unreadable = new host_unreadable("not now");
      const waiting = await f.dispatch(f.request(step));
      expect(waiting, step).toMatchObject({ receiptState: "proposed", recoveryRef: "host_unreadable" });
      expect(f.store.grant?.state.tag, step).toBe("approved");
      if (f.sends.length !== length) expect.unreachable();
      delete f.store.unreadable;
      await f.send(step);
    }
    const f = fixture();
    await f.ready();
    // The step still names its approval, so only the withdrawal can stop it.
    const request = f.request("push");
    if (!(request.approval && f.store.grant)) expect.unreachable();
    f.store.grant.state = { tag: "voided", cause: "revoked", scope: f.store.grant.state.scope };
    f.store.unreadable = new host_unreadable("not now");
    if ((await f.dispatch(request)).receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });

  it("a changed pull request stops the merge as soon as the checks pass", async () => {
    for (const change of ["head", "base", "text", "draft", "closed"]) {
      const f = await atMerge();
      const read = await f.host.liveFacts({ ...f.reads.at(-1), prNumber: 7 } as (typeof f.reads)[number]);
      if (!(read.ok && read.value.pr_state.status === "known")) expect.unreachable();
      const { pr } = read.value.pr_state;
      const more = {
        head: { headSha: old },
        base: { baseSha: old },
        text: { representationDigest: digest("other") },
        draft: { draft: true },
        closed: { state: "closed" as const },
      }[change];
      f.remote.ci = "pending";
      f.remote.facts.pr_state = { status: "known", pr: { ...pr, ...more } };
      const before = f.reads.length;
      expect((await f.dispatch(f.request("merge"))).receiptState, change).toBe("proposed");
      expect(f.reads.length).toBe(before + 1);
      f.remote.ci = "green";
      expect(await f.dispatch(f.request("merge")), change).toMatchObject({
        receiptState: "denied",
        recoveryRef: "approval_outdated",
      });
      expect(f.reads.length).toBe(before + 2);
      expect(f.store.grant?.state.tag, change).toBe("voided");
      f.remote.facts = {};
      expect((await f.dispatch(f.request("merge"))).receiptState, change).toBe("denied");
      if (f.sends.length !== 2) expect.unreachable();
    }
  });

  // Unknown facts would stand in a new plan, and the approval of the old one would be void for nothing.
  it("a proposal that can't read the host just now changes nothing", async () => {
    const f = fixture();
    await f.ready();
    const before = structuredClone(f.store.op);
    const { liveFacts } = f.host;
    const late = { code: "host_unreadable", nonRetryable: true };
    for (const fact of ["repo_visibility", "ref_state", "pr_state"]) {
      Object.assign(f.remote.facts, { [fact]: unknown });
      await expect(f.propose(), fact).rejects.toMatchObject(late);
      f.remote.facts = {};
    }
    f.host.liveFacts = () => Promise.reject(new Error("lost"));
    await expect(f.propose()).rejects.toMatchObject(late);
    f.host.liveFacts = async () => ({ ok: false, error: { kind: "rate_limited", retryAfterMs: 1000 } });
    await expect(f.propose()).rejects.toMatchObject(late);
    f.host.liveFacts = liveFacts;
    expect(f.store.op).toStrictEqual(before);
    if (f.store.grant?.state.tag !== "approved") expect.unreachable();
    await f.propose();
    await f.send("push");
  });

  // Only the checks of the approved head justify waiting.
  it("wrong-head CI refuses merge and a changed PR or missing ancestry voids approval", async () => {
    for (const field of ["checksHead", "branch", "body", "ancestry"] as const) {
      const f = fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      if (field === "checksHead") f.remote.checksHead = old;
      if (field === "branch") f.remote.prHead = old;
      if (field === "body") f.remote.bodyDigest = digest("edit");
      if (field === "ancestry") f.host.mirrorIncludes = async () => false;
      expect((await f.dispatch(f.request("merge"))).receiptState, field).toBe("denied");
      expect(f.store.grant?.state.tag).toBe(field === "checksHead" ? "approved" : "voided");
      if (f.sends.length !== 2) expect.unreachable();
    }
  });

  // An update can word the text anew. What the owner approved still goes out as it was, and new words need a new approval.
  it("an approved item keeps its text when the wording changes, and a new proposal voids the approval", async () => {
    const f = fixture();
    f.store.keepsText = true;
    await f.ready();
    f.store.source.title = "New title";
    f.store.source.body = "New body";
    await f.send("push");
    await f.send("pr");
    const [, opened] = f.sends;
    if (!(opened && "title" in opened)) expect.unreachable();
    expect([opened.title, opened.body]).toStrictEqual(["Title", "Rendered Body"]);

    const again = fixture();
    again.store.keepsText = true;
    await again.ready();
    again.store.source.title = "New title";
    await again.propose();
    if (again.store.op.source.title !== "New title") expect.unreachable();
    if ((await again.dispatch(again.request())).receiptState !== "denied") expect.unreachable();
    if (again.store.grant?.state.tag !== "voided") expect.unreachable();
    if (again.sends.length !== 0) expect.unreachable();
  });

  // A different approval must not finish an operation already started under its predecessor.
  it("the PR cannot switch approvals after the push", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    const grant = f.store.approve();
    grant.state.scope.approvalId = "replacement";
    const request = f.request("pr");
    if (!request.approval) expect.unreachable();
    request.approval.approvalId = "replacement";
    if ((await f.dispatch(request)).receiptState !== "denied") expect.unreachable();
    if (f.store.op.attempts.at(-1)?.reason !== "scope_mismatch") expect.unreachable();
    if (f.sends.length !== 1) expect.unreachable();
  });

  it("a valid digest for a different audience cannot substitute for the planned step", async () => {
    const f = fixture();
    await f.ready();
    const grant = f.store.approve();
    const { scopeDigest, ...scope } = grant.state.scope;
    const entry = scope.steps[0];
    if (!entry) expect.unreachable();
    const { stepScopeDigest: prior, ...fields } = entry;
    fields.audience = digest("other audience");
    scope.steps[0] = { ...fields, stepScopeDigest: stepScopeDigest(fields) };
    grant.state = { tag: "approved", scope: { ...scope, scopeDigest: approvalScopeDigest(scope) } };
    if ((await f.dispatch(f.request())).receiptState !== "denied") expect.unreachable();
    if (f.store.op.attempts.at(-1)?.reason !== "scope_mismatch") expect.unreachable();
    if (f.sends.length !== 0) expect.unreachable();
  });

  it("a joined merge waits for the previous pull request base but refuses a different one", async () => {
    for (const [prBase, expected] of [
      [base, "observed"],
      [old, "proposed"],
      [head, "denied"],
    ] as const) {
      const f = fixture(true);
      f.store.source.previousBaseSha = old;
      await f.ready();
      await f.send("push");
      await f.send("pr");
      f.remote.prBase = prBase;
      const answer = await f.dispatch(f.request("merge"));
      if (answer.receiptState !== expected) expect.unreachable();
      expect(f.sends.length).toBe(2 + Number(expected === "observed"));
      if (expected === "proposed") {
        if (answer.recoveryRef !== "host_unreadable") expect.unreachable();
        f.remote.prBase = base;
        await f.send("merge");
      }
    }
  });

  it("a verified retry cannot rule out a late arrival of an earlier push", async () => {
    const f = await movedAfterPush(true);
    expect(await closeForJoin(f.deps, f.input)).toBe(null);
    if (f.store.op.resolution !== undefined) expect.unreachable();
  });

  it("a lost join answer reuses the closed operation's proof and its old approval sends nothing", async () => {
    const f = await movedAfterPush();
    const close = () => closeForJoin(f.deps, f.input);
    const read = f.host.liveFacts;
    f.host.liveFacts = async () => {
      throw new Error("offline");
    };
    await expect(close()).rejects.toMatchObject({ name: "Error", message: "Cannot verify the pushed change" });
    if (f.store.op.resolution !== undefined) expect.unreachable();
    f.host.liveFacts = read;
    const proof = await close();
    expect(proof).toStrictEqual({
      headRevision: head,
      baseSha: base,
      prNumber: 7,
      representationDigest: f.remote.bodyDigest,
    });
    if (f.store.op.plan.tag !== "abandoned") expect.unreachable();
    if (f.store.grant?.state.tag !== "voided") expect.unreachable();
    f.host.liveFacts = async () => {
      throw new Error("offline again");
    };
    expect(await close()).toStrictEqual(proof);
    if ((await f.dispatch(f.request("merge"))).receiptState !== "denied") expect.unreachable();
    if (f.sends.length !== 2) expect.unreachable();
  });

  it("a join refuses another traversal or approval and a changed, draft, closed or merged pull request", async () => {
    const f = await movedAfterPush();
    const { input, deps } = f;
    expect(await closeForJoin(deps, { ...input, traversalId: "another" })).toBe(null);
    expect(await closeForJoin(deps, { ...input, pushed: { ...input.pushed, approvalId: "another" } })).toBe(null);
    const read = f.host.liveFacts;
    for (const change of [
      { draft: true },
      { state: "closed" },
      { merged: true },
      { representationDigest: digest("edited") },
    ] as const) {
      f.host.liveFacts = async (target) => {
        const result = await read(target);
        if (!(result.ok && result.value.pr_state.status === "known")) expect.unreachable();
        const pr = { ...result.value.pr_state.pr, ...change };
        return { ok: true, value: { ...result.value, pr_state: { status: "known", pr } } };
      };
      expect(await closeForJoin(deps, input)).toBe(null);
      if (f.store.op.resolution !== undefined) expect.unreachable();
      if (f.store.op.plan.tag !== "in_progress") expect.unreachable();
    }
  });

  it("a confirmed conflict before queue entry takes precedence over missing checks", async () => {
    const f = await atQueue();
    f.remote.ci = "none";
    const { readQueue } = f.host;
    f.host.readQueue = async (target) => {
      const read = await readQueue(target);
      if (!read.ok) expect.unreachable();
      return { ok: true, value: { ...read.value, pr: { ...read.value.pr, conflict: true } } };
    };
    expect(await f.ask()).toMatchObject({ receiptState: "denied", recoveryRef: "base_moved" });
    if (f.store.grant?.state.tag !== "voided") expect.unreachable();
    expect(f.calls).toStrictEqual(["main"]);
  });

  // Why: the group can include a change that landed after approval. Its real parent must reach the gate.
  it("a queued merge waits behind another change and proves its real first parent", async () => {
    const f = await atQueue();
    f.remote.prBase = old;
    f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    f.remote.facts.headIncludesBase = { status: "unknown", reason: "ancestry_unverified" };
    f.remote.ci = "pending";
    if ((await f.ask()).receiptState !== "proposed") expect.unreachable();
    expect(f.calls).toStrictEqual(["main"]);
    expect(readShipment(f.store.op).mergeTried, "it only waited for the checks").toBe(false);
    f.remote.ci = "green";
    for (let i = 0; i < 4; i++)
      expect(await f.ask()).toMatchObject({ receiptState: "proposed", recoveryRef: "in_merge_queue" });
    expect(f.calls).toStrictEqual(["main", "main", head]);
    if (f.sends.length !== 2) expect.unreachable();
    // The queue can merge at any time now, and no proof says so yet.
    expect(readShipment(f.store.op)).toMatchObject({ mergeTried: true, completion: null });
    const { liveFacts, probeMerge } = f.host;
    f.host.liveFacts = async (target) => {
      const read = await liveFacts(target);
      if (!(read.ok && read.value.pr_state.status === "known")) expect.unreachable();
      const pr = { ...read.value.pr_state.pr, state: "closed", merged: true } as const;
      return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
    };
    f.host.probeMerge = async (input) => {
      if (input.expectedBaseSha !== undefined) expect.unreachable();
      const proof = await probeMerge(input);
      if (
        !(proof.ok && proof.result.variant === "present_matching" && proof.result.evidence.probe === "pr_merged_at_sha")
      )
        expect.unreachable();
      return { ok: true, result: { ...proof.result, evidence: { ...proof.result.evidence, firstParentSha: old } } };
    };
    if ((await f.ask()).receiptState !== "uncertain") expect.unreachable();
    const proof = await f.probe("merge", "reconciling");
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    await f.api["effect.reconcile.v1"]({
      operationId: f.store.op.operationId,
      stepId: "merge",
      scope: f.proposal.scope,
      variant: "probe",
      probeEvidenceRef: proof.evidenceRef,
      reconcileAttempt: 1,
    });
    expect(readShipment(f.store.op).completion).toMatchObject({
      mergedRevision: merged,
      firstParent: old,
      queued: true,
    });
  });

  for (const lands of [false, true]) {
    it(`an expired queue wait ${lands ? "adopts a merge during removal" : "confirms removal"}`, async () => {
      const f = await atQueue(true);
      await f.ask();
      f.store.waitsUntil = new Date(f.time.value).toISOString();
      if (lands) {
        f.host.dequeuePr = async () => {
          f.merged();
          const read = await f.host.readQueue({ repo: f.store.op.source.repo, prNumber: 1 });
          if (!read.ok) expect.unreachable();
          return { ok: true, value: read.value.current };
        };
      }
      const settle = () =>
        f.api["effect.settleRound.v1"]({
          operationId: f.store.op.operationId,
          stepId: "merge",
          scope: f.proposal.scope,
        });
      const expected = lands ? { variant: "present_matching" } : { code: "shipment_refused" };
      if (!lands) {
        f.store.failCommit = true;
        await expect(settle()).rejects.toThrow("commit_failed");
      }
      await expect(settle()).resolves.toMatchObject(expected);
      await expect(settle()).resolves.toMatchObject(expected);
      expect(f.store.op.plan.tag).toBe(lands ? "complete" : "refused");
      expect(f.calls).toStrictEqual(lands ? ["main", head] : ["main", head, "entry"]);
      expect(f.sends).toHaveLength(0);
    });
  }

  it("round recovery waits for a queued merge and proves it without another send", async () => {
    const f = await atQueue(true);
    expect(await f.ask()).toMatchObject({ receiptState: "proposed", recoveryRef: "in_merge_queue" });
    const { operationId } = f.store.op;
    const probe = () =>
      f.api["effect.settleRound.v1"]({
        operationId,
        stepId: "merge",
        scope: f.proposal.scope,
      });
    await expect(probe()).resolves.toMatchObject({ code: "pending" });
    f.merged();
    await expect(probe()).resolves.toMatchObject({ variant: "present_matching" });
    expect(f.store.op.plan.tag).toBe("complete");
    expect(f.calls).toStrictEqual(["main", head]);
    expect(f.sends).toHaveLength(0);
  });

  it("an expired wait removes an entry even when the worker died before storing the enqueue", async () => {
    const f = await atQueue();
    const { enqueuePr } = f.host;
    f.host.enqueuePr = async (input) => {
      f.store.failCommit = true;
      return enqueuePr(input);
    };
    await expect(f.ask()).rejects.toThrow(/commit_failed/);
    f.time.value += 5 * 60_000;
    f.hide();
    const settle = () =>
      f.api["effect.settleRound.v1"]({
        operationId: f.store.op.operationId,
        stepId: "merge",
        scope: f.proposal.scope,
      });
    await expect(f.probe("merge", "reconciling")).resolves.toMatchObject({ code: "queue_unsettled" });
    await expect(settle()).resolves.toMatchObject({ code: "queue_unsettled" });
    expect(f.store.op.queued).toBeUndefined();
    expect(readShipment(f.store.op).mergeTried).toBe(true);
    f.store.waitsUntil = new Date(f.time.value).toISOString();
    await expect(settle()).resolves.toMatchObject({ variant: "absent", authoritative: true });
    expect(f.store.op.plan.tag).toBe("abandoned");
    expect(f.calls).toStrictEqual(["main", head, "entry"]);
  });

  // Why: only a conflict calls for a join. An owner removing the change must be obeyed, and a failure that names no tested
  // commit has nothing to show the writer.
  for (const reason of ["failed_checks", "merge_conflict", "manual"]) {
    it(`a queued merge removed for ${reason} stops`, async () => {
      const f = await atQueue();
      await f.ask();
      f.remove(reason);
      const answer = await f.ask();
      if (answer.receiptState !== "denied") expect.unreachable();
      expect(answer.recoveryRef).toBe(reason === "merge_conflict" ? "base_moved" : "operation_refused:removed");
      expect(f.store.grant?.state.tag).toBe(reason === "merge_conflict" ? "voided" : "approved");
      expect(f.calls).toStrictEqual(["main", head]);
      const { projectId, itemId, traversalId } = f.proposal.scope;
      if (!(itemId && traversalId)) expect.unreachable();
      if (reason === "merge_conflict")
        if (
          !(await closeForJoin(f.deps, {
            projectId,
            itemId,
            traversalId,
            stageId: "ship",
            number: 1,
            requestId: "join",
            pushed: { operationId: answer.operationId, approvalId: "approval" },
          }))
        )
          expect.unreachable();
    });
  }

  it("keeps a removed queue group pending while its own checks are running", async () => {
    const f = await atQueue();
    await f.ask();
    f.remove("failed_checks", merged);
    f.host.getChecks = async () => ({ ok: true, value: { headSha: merged, overall: "pending", entries: [] } });
    expect(await f.ask()).toMatchObject({ receiptState: "proposed" });
    expect(readChecks(f.store.op)).toBeUndefined();
  });

  it("reports the failed queue group over the green pull request", async () => {
    const f = await atQueue();
    await f.ask();
    f.remove("failed_checks", merged);
    f.host.getChecks = async () => ({ ok: true, value: { ...redTarget.value, headSha: merged } });
    expect(await f.ask()).toMatchObject({ receiptState: "denied" });
    expect(readChecks(f.store.op)).toMatchObject({ headSha: merged, overall: "failed" });
  });

  // Why: only the queue tested the change on the newest target. Its writer has to hear what failed there, or the change is
  // joined and queued again and again.
  for (const alone of [true, false]) {
    it(`a check that failed in the queue goes back to the writer${alone ? " of a merge alone" : ""}`, async () => {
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
        if (sha !== merged) expect.unreachable();
        return read;
      };
      expect(await f.ask()).toMatchObject({ receiptState: "proposed", recoveryRef: "host_unreadable" });
      read = { ok: true, value: group("pending") };
      const running = await f.ask();
      expect([running.receiptState, running.recoveryRef]).toStrictEqual(["proposed", undefined]);
      const checks = { ...group("failed"), awaited: "ci_failed:test" };
      read = { ok: true, value: checks };
      const request = f.request("merge");
      // The queue's result is final. Nobody runs it again, so there is no wait.
      expect(await f.dispatch(request)).toMatchObject({ receiptState: "denied", recoveryRef: "ci_failed:test" });
      const key = proofRequest(request.operationId, request.dispatchAttemptId);
      const { op } = f.store;
      expect(readFailedMerge(op, key)).toMatchObject({ headRevision: head, baseRevision: base, checks });
      expect(readFailedMerge({ ...op, queued: undefined }, key)).toBe(null);
      const failed = { inQueue: true, names: ["test"], hostNames: checks.entries.map(({ name }) => name) };
      expect(readFailedCheck(op)).toMatchObject(failed);
      expect(readFailedCheck(op, request.dispatchAttemptId)).toMatchObject(failed);
      // Another attempt was not denied by a check.
      const other = op?.attempts.find((a) => a.request.dispatchAttemptId !== request.dispatchAttemptId);
      if (!other) expect.unreachable();
      expect(readFailedCheck(op, other.request.dispatchAttemptId)).toBeUndefined();
      expect(readFailedCheck(op, "unknown")).toBeUndefined();
      expect(f.calls).toStrictEqual(["main", head]);
    });
  }

  // Why: everybody can read the log of a public repository, so it is no private text. Only the host's answer at the
  // failure counts.
  for (const queued of [true, false]) {
    it(`a check that failed in a ${queued ? "merge queue" : "direct merge"} says if the repository was public then`, async () => {
      const visibility = (kind: "public" | "private" | "internal") =>
        ({ status: "known", visibility: kind, ownerType: "User", defaultBranch: "main" }) as const;
      for (const [now, expected] of [
        [visibility("public"), true],
        [visibility("private"), false],
        [visibility("internal"), false],
        [unknown, false],
      ] as const) {
        const queue = queued ? await atQueue() : null;
        const f = queue ?? (await atMerge());
        f.remote.facts.repo_visibility = visibility(expected ? "private" : "public");
        if (queue) {
          await f.dispatch(f.request("merge"));
          queue.remove("failed_checks", merged);
          f.host.getChecks = async () => ({ ok: true, value: { ...redTarget.value, headSha: merged } });
        } else f.remote.ci = "failed";
        f.remote.facts.repo_visibility = now;
        const request = f.request("merge");
        expect((await f.dispatch(request)).receiptState).toBe("denied");
        const key = proofRequest(request.operationId, request.dispatchAttemptId);
        expect(readFailedMerge(f.store.op, key)?.publicVisibility).toBe(expected);
      }
    });
  }

  // Why: a corrected change must not be sent back for the failure that it corrected.
  it("an earlier failure in the queue isn't the next change's when its place there is unclear", async () => {
    for (const added of [false, true]) {
      const f = await atQueue();
      f.remove("failed_checks", merged);
      const { enqueuePr } = f.host;
      f.host.enqueuePr = async (input) => {
        f.host.enqueuePr = enqueuePr;
        if (added) await enqueuePr(input);
        throw new Error("lost");
      };
      if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
      if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
      // It is added once either way.
      expect(f.calls).toStrictEqual(["main", head]);
      f.remove("merge_conflict");
      if ((await f.ask()).recoveryRef !== "base_moved") expect.unreachable();
    }
  });

  it("a lost enqueue answer cannot leave a change queued without approval", async () => {
    for (const cause of ["withdrawn", "held", "edited"]) {
      const f = await atQueue();
      f.remove("failed_checks", merged);
      const { enqueuePr } = f.host;
      f.host.enqueuePr = async (input) => {
        await enqueuePr(input);
        throw new Error("lost");
      };
      if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
      const grant = f.store.grant;
      if (!grant) expect.unreachable();
      if (cause === "withdrawn") grant.state = { tag: "voided", cause: "revoked", scope: grant.state.scope };
      if (cause === "held") Object.assign(f.store.access, { approverEligible: false });
      if (cause === "edited") f.remote.bodyDigest = digest("edit");
      const answer = await f.ask();
      if (cause === "held") expect(answer.recoveryRef).toBe("approval_held");
      else expect(answer.receiptState).toBe("denied");
      expect(f.calls, cause).toStrictEqual(["main", head, "entry"]);
    }
  });

  it("an enqueue that never reached the host retries only after fresh checks pass", async () => {
    const f = await atQueue();
    f.notQueued();
    const { enqueuePr } = f.host;
    f.host.enqueuePr = async () => {
      f.host.enqueuePr = enqueuePr;
      throw new Error("lost");
    };
    if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
    f.remote.ci = "pending";
    if ((await f.ask()).receiptState !== "proposed") expect.unreachable();
    expect(f.calls).toStrictEqual(["main"]);
    f.remote.ci = "green";
    if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
    expect(f.calls).toStrictEqual(["main", head]);
  });

  it("a change that the queue removed for a failure that nobody finds is refused", async () => {
    const f = await atQueue();
    await f.ask();
    f.remove("failed_checks", merged);
    f.host.getChecks = async () => ({ ok: true, value: { headSha: merged, overall: "green", entries: [] } });
    const { receiptState, recoveryRef } = await f.ask();
    expect([receiptState, recoveryRef]).toStrictEqual(["denied", "operation_refused:removed"]);
  });

  // Why: the host can merge on its own until it confirms removal. A failed cleanup must retry.
  it("a queued merge leaves the queue when its approval is gone", async () => {
    const f = await atQueue();
    await f.ask();
    const grant = f.store.grant;
    if (!grant) expect.unreachable();
    grant.state = { tag: "voided", cause: "revoked", scope: grant.state.scope };
    const request = f.request("merge");
    const remove = f.host.dequeuePr;
    f.host.dequeuePr = async () => {
      throw new Error("offline");
    };
    await expect(f.dispatch(request)).rejects.toThrow();
    f.host.dequeuePr = remove;
    if ((await f.dispatch(request)).receiptState !== "denied") expect.unreachable();
    expect(f.calls).toStrictEqual(["main", head, "entry"]);
  });

  // Why: an open operation keeps every other ticket of the project from its delivery. The stage joins without closing it.
  it("a merge alone that clashed in the queue closes its operation for the join", async () => {
    const f = await atQueue(true);
    await f.ask();
    if (f.store.op.plan.tag !== "in_progress") expect.unreachable();
    f.remove("merge_conflict");
    expect(await f.ask()).toMatchObject({ receiptState: "denied", recoveryRef: "base_moved" });
    expect<unknown>(f.store.op.plan.tag).toBe("refused");
  });

  it("the sweep of an ended item removes a merge alone from the queue", async () => {
    const f = await atQueue(true);
    await f.ask();
    expect(await sweep(f)).toBe("pending");
    expect(f.calls).toStrictEqual(["main", head, "entry"]);
    expect(await sweep(f)).toBe("settled");
  });

  // Why: an enqueue can succeed before the reply is lost, and the host merges on its own. When the item ends first, by
  // a cancel, a withdrawal or the time limit, only the sweep can still take the change out.
  it("a queued merge survives a lost answer, and the sweep of an ended item removes it", async () => {
    const f = await atQueue();
    const put = f.host.enqueuePr;
    f.host.enqueuePr = async (input) => {
      await put(input);
      throw new Error("lost");
    };
    if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
    if ((await f.ask()).recoveryRef !== "in_merge_queue") expect.unreachable();
    expect(f.calls).toStrictEqual(["main", head]);
    expect(await sweep(f)).toBe("pending");
    expect(f.calls).toStrictEqual(["main", head, "entry"]);
    expect(await sweep(f)).toBe("settled");
    // A repeated sweep must keep the same answer after the place has been given back.
    expect(await sweep(f)).toBe("settled");
  });

  // Why: a worker that stops leaves an unclear dispatch. The probe then proves only that nothing was merged yet, and the
  // change still waits in the queue.
  it("the sweep removes a queued merge also after an unclear dispatch was probed", async () => {
    const f = await atQueue();
    await f.ask();
    f.store.afterCommit = async () => {
      throw new Error("killed after reservation");
    };
    const request = f.request("merge");
    await expect(f.dispatch(request)).rejects.toThrow();
    if ((await f.dispatch(request)).receiptState !== "uncertain") expect.unreachable();
    f.time.value += 3_600_000;
    await f.probe("merge", "reconciling");
    expect(await sweep(f)).toBe("pending");
    if (!f.calls.includes("entry")) expect.unreachable();
  });

  // Why: a broken target makes every change on it red. Once it is repaired, only a join shows whether the change is good.
  it("a red change is joined with a moved target before it goes into a queue", async () => {
    for (const repairsTarget of [undefined, true] as const) {
      const f = await atQueue(false, repairsTarget);
      const ask = mergeAsker(f);
      f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
      f.remote.baseChecks = redTarget;
      expect(await ask(0, "failed")).toStrictEqual(["denied", "base_moved"]);
      expect(f.calls).toStrictEqual(["main"]);
    }
  });

  // Why: on a busy target the change would be joined again and again, and its writer would never hear of the failure.
  it("a check that only the change broke goes back to its writer, although the queue's target has moved", async () => {
    const f = await atQueue();
    const ask = mergeAsker(f);
    f.remote.prBase = old;
    f.remote.facts.base_ref = { status: "known", state: "present", sha: old };
    f.remote.facts.headIncludesBase = { status: "unknown", reason: "ancestry_unverified" };
    // The old target's own run decides whose fault it is, so it is waited for.
    const { baseChecks } = f.remote;
    f.remote.baseChecks = { ok: true, value: { headSha: base, overall: "pending", entries: [] } };
    expect(await ask(5, "failed")).toStrictEqual(["proposed", undefined]);
    f.remote.baseChecks = baseChecks;
    expect(await ask(6, "failed")).toStrictEqual(red);
    const { op } = f.store;
    const last = op.attempts.at(-1)?.request;
    if (!last) expect.unreachable();
    const key = proofRequest(op.operationId, last.dispatchAttemptId);
    expect(readFailedMerge(op, key)).toMatchObject({ baseRevision: base, checks: { overall: "failed" } });
    expect(readFailedMerge({ ...op, viaQueue: false }, key), "a direct merge needs the approved target").toBe(null);
  });

  // Why: a rule that can't be read just now must not send a direct merge that a queue refuses for good.
  it("without a required queue CI still leads to one direct merge", async () => {
    const f = await atMerge();
    let reads = 0;
    const ask = () => f.dispatch(f.request("merge"));
    const { readQueue } = f.host;
    f.host.readQueue = async (input) => {
      if (reads++ === 0) throw new Error("offline");
      return readQueue(input);
    };
    expect(await ask()).toMatchObject({ receiptState: "proposed", recoveryRef: "host_unreadable" });
    f.remote.ci = "pending";
    if ((await ask()).receiptState !== "proposed") expect.unreachable();
    f.remote.ci = "green";
    await f.send("merge");
    if (reads !== 3) expect.unreachable();
    expect(f.sends[2]).toMatchObject({ headRef: "factory/item", expectedHeadSha: head });
  });
});
