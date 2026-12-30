import { afterEach, describe, expect, it, mock } from "bun:test";
import type { StepDispatchRequest } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { type ClosePrRequest, HOST_UNREADABLE } from "@acharapakha/factory-ports/code-host";
import * as broker from "../src/activities/index.ts";
import { readChange } from "../src/api/index.ts";
import { base, fixture, head, merged, old } from "./fakes.ts";

function publication(existing = false) {
  const f = fixture(existing);
  f.proposal.steps.pop();
  f.proposal.effectClass = "open_pr";
  f.proposal.operationKey = "publication";
  return f;
}

function mergeOnly() {
  const f = fixture(true);
  const merge = f.proposal.steps.pop();
  if (!merge) expect.unreachable();
  f.proposal.steps = [{ ...merge, dependsOn: [] }];
  f.proposal.operationKey = "finish";
  f.store.source.expectedOldRevision = f.remote.ref = head;
  return f;
}

const pull = { variant: "known", connectorInstanceId: "connector", repo: { owner: "org", name: "repo" }, number: 7 };

const advanced = "5".repeat(40);

function moveBase({ remote }: ReturnType<typeof fixture>) {
  remote.facts.base_ref = { status: "known", state: "present", sha: advanced };
  remote.facts.headIncludesBase = {
    status: "known",
    headSha: head,
    baseSha: advanced,
    baseBranch: "main",
    includesBase: false,
  };
}

async function moveAfterPush(f: ReturnType<typeof fixture>) {
  await f.ready();
  await f.send("push");
  moveBase(f);
}

async function finishPublication(f: ReturnType<typeof fixture>) {
  const request = f.request("pr");
  const answer = await f.dispatch(request);
  if (answer.receiptState !== "observed") expect.unreachable();
  expect(await f.dispatch(request)).toStrictEqual(answer);
  if (f.sends.length !== 2) expect.unreachable();
  const proof = await f.probe("pr");
  if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
  if (f.store.op.plan.tag !== "complete") expect.unreachable();
  if (broker.readPublication(f.store.op)?.baseRevision !== base) expect.unreachable();
}

function joinAfterPush(f: ReturnType<typeof fixture>, request: StepDispatchRequest) {
  const { projectId, itemId, traversalId } = request.scope;
  if (!(itemId && traversalId && request.approval)) expect.unreachable();
  const pushed = { operationId: request.operationId, approvalId: request.approval.approvalId };
  return () =>
    broker.closeForJoin(f.deps, {
      projectId,
      itemId,
      traversalId,
      stageId: "ship",
      number: 1,
      requestId: "join",
      pushed,
    });
}

// Recreate the old stored tuple independently of the broker's current calculation.
function oldBinding(op: broker.BrokerOperation) {
  const triggers_executor = { status: "known", triggeredJobs: [], workflowDigest: digest("workflows") };
  const steps = op.steps.map(({ action, destination, facts, live }) => {
    if (!live) expect.unreachable();
    const audience = { status: "known", members: [], teams: [], appInstallations: [] };
    const integrations = { status: "unknown", reason: "missing_permission" };
    Object.assign(live, { audience, integrations, triggers_executor });
    destination.reach = "project_active";
    destination.triggersExecutor = "no";
    destination.audience = facts.audience = digest([live.repo_visibility as JsonValue, audience, integrations]);
    return [
      action,
      destination.reach,
      facts.targetRef,
      facts.audience,
      facts.finalRepresentationDigest,
      triggers_executor,
      action === "update_pr" ? (op.source.expectedPreviousRepresentationDigest ?? null) : null,
    ];
  });
  op.bindingDigest = digest(JSON.parse(JSON.stringify([op.source, steps])));
}

describe("publication", () => {
  afterEach(() => {
    mock.restore();
  });

  it("closes only the pending approval of a conflicted merge and can repeat the close", async () => {
    for (const tag of ["pending", "approved", "denied"] as const) {
      const f = mergeOnly();
      await f.ready();
      const grant = f.store.grant;
      if (!grant) expect.unreachable();
      grant.state = { tag, scope: grant.state.scope };
      const { operationId, operationKey, scope, stepId: mergeStepId } = f.request("merge");
      const input = { operationKey, scope, mergeStepId, approvalId: grant.state.scope.approvalId };
      expect(await broker.closeConflictedMerge(f.store, operationId, { ...input, mergeStepId: "other" })).toBe(false);
      for (let attempt = 0; attempt < 2; attempt++)
        expect(await broker.closeConflictedMerge(f.store, operationId, input)).toBe(tag === "pending");
      expect(f.store.grant?.state).toEqual(
        tag === "pending" ? { ...grant.state, tag: "voided", cause: "target_changed" } : grant.state,
      );
    }
  });

  it("the ended-item sweep closes a completed publication once and keeps its branch", async () => {
    const f = publication();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    let closed = 0;
    let unreadable = true;
    const comment = "The factory closed this pull request after the work item ended without merging the change.";
    const host: typeof f.host = {
      ...f.host,
      async liveFacts(target) {
        if (unreadable) throw new Error("offline");
        const read = await f.host.liveFacts(target);
        if (!closed || !read.ok || read.value.pr_state.status !== "known") return read;
        const pr = { ...read.value.pr_state.pr, state: "closed" as const };
        return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
      },
      async closePr(request: ClosePrRequest) {
        expect(request).toStrictEqual({
          repo: f.store.op.source.repo,
          prNumber: 7,
          expectedHeadSha: head,
          comment,
        });
        closed++;
        return { ok: true, value: undefined } as const;
      },
    };
    const recover = () => broker.recoverShipment({ ...f.deps, host, endedItems: f.store }, f.store.op.operationId);
    expect(await recover()).toBe("settled");
    if (closed !== 0) expect.unreachable();
    unreadable = false;
    expect(await recover()).toBe("settled");
    expect(await recover()).toBe("settled");
    expect<unknown>(closed).toBe(1);
    if (f.remote.ref !== head) expect.unreachable();
  });

  it("the sweep leaves delivered, running and uncertain shipments alone", async () => {
    for (const status of ["delivered", "running", "uncertain"] as const) {
      const f = status === "running" ? publication() : fixture();
      await f.ready();
      await f.send("push");
      await f.send("pr");
      const close = mock(f.host.closePr);
      f.host.closePr = close;
      if (status === "uncertain") {
        f.host.mergePr = async () => {
          throw new Error("disconnected");
        };
        if ((await f.dispatch(f.request("merge"))).receiptState !== "uncertain") expect.unreachable();
        f.hide();
      } else if (status === "delivered") {
        await f.send("merge");
      }
      const endedItems =
        status === "running"
          ? {
              async transaction() {
                throw new Error("item_not_ended");
              },
            }
          : f.store;
      const recover = () => broker.recoverShipment({ ...f.deps, endedItems }, f.store.op.operationId);
      if (status === "running") await expect(recover()).rejects.toThrow(/item_not_ended/);
      else expect(await recover()).toBe(status === "uncertain" ? "pending" : "settled");
      expect(close.mock.calls.length, status).toBe(0);
    }
  });

  it("cleanup skips existing pull requests and changed or already merged heads", async () => {
    for (const status of ["existing", "moved", "merged"] as const) {
      const f = publication(status === "existing");
      await f.ready();
      if (status === "existing") f.remote.ref = old;
      await f.send("push");
      await f.send("pr");
      if (status === "moved") f.remote.ref = old;
      if (status === "merged") {
        const { liveFacts } = f.host;
        f.host.liveFacts = async (target) => {
          const read = await liveFacts(target);
          if (!read.ok || read.value.pr_state.status !== "known") return read;
          const pr = { ...read.value.pr_state.pr, merged: true };
          return { ok: true, value: { ...read.value, pr_state: { status: "known", pr } } };
        };
      }
      const close = mock(f.host.closePr);
      f.host.closePr = close;
      expect(await broker.recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId)).toBe("settled");
      expect(close.mock.calls.length, status).toBe(0);
    }
  });

  it("a move before publication leaves the operation planned for a join", async () => {
    for (const existing of [false, true]) {
      const f = publication(existing);
      await f.ready();
      moveBase(f);
      expect(await f.dispatch(f.request())).toMatchObject({ receiptState: "denied", recoveryRef: "base_moved" });
      if (f.store.op.plan.tag !== "planned") expect.unreachable();
      expect(f.sends).toStrictEqual([]);
    }
  });

  it("a move after a released push closes the unsent publication for a join", async () => {
    const f = publication();
    await f.ready();
    f.host.pushBranch = async () => ({
      ok: false,
      error: { kind: "precondition_failed", reason: HOST_UNREADABLE, expected: old, actual: head },
    });
    if ((await f.dispatch(f.request())).receiptState !== "proposed") expect.unreachable();
    if (f.store.op.plan.tag !== "in_progress") expect.unreachable();
    moveBase(f);
    expect(await f.dispatch(f.request())).toMatchObject({ receiptState: "denied", recoveryRef: "base_moved" });
    expect<unknown>(f.store.op.plan.tag).toBe("refused");
  });

  it("a move after the push still allows publication to finish", async () => {
    const after = publication();
    await moveAfterPush(after);
    await finishPublication(after);
  });

  // Why: a join after a push needs a proved pull request and a refusal of the merge under the old approval.
  for (const existing of [false, true]) {
    it(`a three-step delivery ${existing ? "updates" : "opens"} its pull request after a move and stops at merge`, async () => {
      const f = fixture(existing);
      await moveAfterPush(f);
      f.remote.prBase = advanced;
      await f.send("pr");
      const request = f.request("merge");
      expect(await f.dispatch(request)).toMatchObject({
        receiptState: "denied",
        recoveryRef: "base_moved",
      });
      if (f.sends.length !== 2) expect.unreachable();
      expect(f.sends[1]).toMatchObject(existing ? { prNumber: 7 } : { operationId: request.operationId });
      if (broker.readShipment(f.store.op).completion !== null) expect.unreachable();

      const close = joinAfterPush(f, request);
      const proof = await close();
      expect(proof).toStrictEqual({
        headRevision: head,
        baseSha: advanced,
        prNumber: 7,
        representationDigest: f.remote.bodyDigest,
      });
      f.remote.prBase = base;
      expect(await close()).toStrictEqual(proof);
    });
  }

  // Why: the pull request may still show the approved base when the target has moved.
  it("a publication can update a pull request still showing the approved base", async () => {
    const f = publication(true);
    await moveAfterPush(f);
    await finishPublication(f);
  });

  // Why: a move during the connector's last read cannot turn a temporary failure into a final refusal.
  it("a publication waits when the connector cannot read the pull request and the target moves", async () => {
    const f = publication(true);
    await f.ready();
    await f.send("push");
    const { updatePr } = f.host;
    f.host.updatePr = async () => {
      moveBase(f);
      return {
        ok: false,
        error: { kind: "precondition_failed", reason: "host_unreadable", expected: "a", actual: "b" },
      };
    };
    expect(await f.dispatch(f.request("pr"))).toMatchObject({
      receiptState: "proposed",
      recoveryRef: "host_unreadable",
    });
    if (f.sends.length !== 1) expect.unreachable();
    f.host.updatePr = updatePr;
    await finishPublication(f);
  });

  it("opening or updating a pull request completes publication only after both proofs", async () => {
    for (const existing of [false, true]) {
      const f = publication(existing);
      await f.ready();
      await f.send("push");
      if ((await f.dispatch(f.request("pr"))).receiptState !== "observed") expect.unreachable();
      expect(broker.readPublication(f.store.op)).toBe(null);
      await f.probe("pr");
      if (f.store.op.plan.tag !== "complete") expect.unreachable();
      expect(f.store.grant?.rows.map((r) => r.state)).toStrictEqual(["consumed", "consumed"]);
      if (broker.readShipment(f.store.op).completion !== null) expect.unreachable();
      expect<unknown>(readChange(f.store.op).pullRequest).toStrictEqual(pull);
      expect(broker.readPublication(f.store.op)).toStrictEqual({
        repo: f.store.source.repo,
        branch: "factory/item",
        baseBranch: "main",
        headRevision: head,
        baseRevision: base,
        prNumber: 7,
        representationDigest: f.remote.bodyDigest,
      });
    }
  });

  it("a stored update still proves publication under its original workflow and previous text digests", async () => {
    const f = publication(true);
    await f.ready();
    await f.send("push");
    await f.send("pr");
    const { op } = f.store;
    const proof = broker.readPublication(op);
    if (!proof) expect.unreachable();
    oldBinding(op);
    expect(broker.readPublication(op)).toStrictEqual(proof);
    const live = op.steps[1]?.live;
    if (!(live?.pr_state.status === "known")) expect.unreachable();
    const previous = live.pr_state;
    Object.assign(live, { pr_state: { ...previous, pr: { ...previous.pr, representationDigest: digest("edited") } } });
    expect(broker.readPublication(op)).toBe(null);
    Object.assign(live, { pr_state: previous, triggers_executor: { status: "unknown", reason: "timeout" } });
    expect(broker.readPublication(op)).toBe(null);
  });

  it("a waiting merge with an old approval asks again before spending a use", async () => {
    const f = mergeOnly();
    await f.propose();
    oldBinding(f.store.op);
    const approval = f.store.approve();
    const request = f.request("merge");
    const answer = await f.dispatch(request);
    expect(answer).toMatchObject({ receiptState: "denied", recoveryRef: "approval_withdrawn" });
    expect(await f.dispatch(request)).toStrictEqual(answer);
    if (f.store.grant?.state.tag !== "voided") expect.unreachable();
    expect(f.store.grant?.rows).toStrictEqual([]);
    expect(f.sends).toStrictEqual([]);
    await f.propose();
    expect(f.store.op.bindingDigest).not.toBe(approval.bindingDigest);
    f.store.approve();
    await f.send("merge");
  });

  it("a verified push and pull request cannot spend an old combined approval on a merge", async () => {
    const f = fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    oldBinding(f.store.op);
    const { rows } = f.store.grant ?? {};
    f.store.approve();
    if (!(f.store.grant && rows)) expect.unreachable();
    f.store.grant.rows = rows;
    expect(await f.dispatch(f.request("merge"))).toMatchObject({
      receiptState: "denied",
      recoveryRef: "approval_outdated",
    });
    if (f.store.grant?.state.tag !== "voided") expect.unreachable();
    expect(f.store.grant.rows).toStrictEqual(rows);
    if (f.sends.length !== 2) expect.unreachable();
  });

  it("inconsistent records and complete shipments cannot prove publication", async () => {
    const f = publication();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    const { op } = f.store;
    const ship = fixture();
    await ship.ready();
    for (const id of ["push", "pr", "merge"]) await ship.send(id);
    for (const bad of [
      null,
      {},
      ship.store.op,
      { ...op, verifiedPrNumber: 8 },
      { ...op, source: { ...op.source, baseRevision: old } },
      { ...op, approvalId: "other" },
      { ...op, attempts: [] },
      { ...op, attempts: op.attempts.map((a) => ({ ...a, request: { ...a.request, operationId: "other" } })) },
      { ...op, proposal: { ...op.proposal, scope: { ...op.proposal.scope, itemId: "another" } } },
      { ...op, observations: op.observations.slice(1) },
      { ...op, observations: op.observations.slice(0, 1) },
      { ...op, steps: ship.store.op.steps },
      { ...op, plan: { ...op.plan, steps: ship.store.op.plan.steps } },
      ...op.plan.steps.map((step) => ({
        ...op,
        plan: {
          ...op.plan,
          steps: op.plan.steps.map((s) => (s === step ? { ...s, receipt: { ...s.receipt, tag: "observed" } } : s)),
        },
      })),
      { ...op, steps: op.steps.map((s) => ({ ...s, rendered: { digest: digest("edit") } })) },
    ])
      expect(broker.readPublication(bad)).toBe(null);
  });

  it("a merge uses the published text and its own single approved use", async () => {
    const f = mergeOnly();
    await f.ready();
    expect<unknown>(readChange(f.store.op).pullRequest).toStrictEqual(pull);
    const request = f.request("merge");
    const answer = await f.dispatch(request);
    if (answer.receiptState !== "observed") expect.unreachable();
    expect(await f.dispatch(request)).toStrictEqual(answer);
    await f.probe("merge");
    if (f.store.op.plan.tag !== "complete") expect.unreachable();
    if (f.store.grant?.state.tag !== "consumed") expect.unreachable();
    expect(f.reservations).toStrictEqual(["reserved"]);
    expect(f.sends).toMatchObject([
      {
        prNumber: 7,
        headRef: "factory/item",
        expectedHeadSha: head,
      },
    ]);
    expect<unknown>(readChange(f.store.op).pullRequest).toStrictEqual({ ...pull, mergeRevision: merged });
  });

  it("even with the same binding a publication approval has no merge step", async () => {
    const p = publication();
    await p.ready();
    const f = mergeOnly();
    await f.propose();
    const approval = p.request("pr").approval;
    if (!(approval && p.store.grant)) expect.unreachable();
    f.store.grant = { ...p.store.grant, bindingDigest: f.store.op.bindingDigest };
    if ((await f.dispatch({ ...f.request("merge"), approval })).receiptState !== "denied") expect.unreachable();
    expect(f.store.grant.rows).toStrictEqual([]);
    if (f.sends.length !== 0) expect.unreachable();
    f.store.approve();
    await f.send("merge");
  });

  it("a merge requires the published head and an existing pull request", async () => {
    const f = mergeOnly();
    f.store.source.expectedOldRevision = f.remote.ref = old;
    await expect(f.propose()).rejects.toThrow();
    f.store.source.openPr = null;
    delete f.store.source.expectedPreviousRepresentationDigest;
    f.store.source.expectedOldRevision = f.remote.ref = head;
    await expect(f.propose()).rejects.toThrow();
  });

  // The gate reads the target branch itself. Refusing here would end the ticket, where a join only has to go on.
  it("a target branch that moved after the publication is left for the gate to find", async () => {
    const f = mergeOnly();
    f.remote.prBase = old;
    if ((await f.propose()).disposition !== "allowed") expect.unreachable();
  });

  it("a publication cannot include a merge", async () => {
    const f = fixture();
    f.proposal.effectClass = "open_pr";
    await expect(f.propose()).rejects.toThrow();
  });

  for (const change of ["head", "text", "base", "draft"]) {
    it(`a changed ${change} stops a merge after approval`, async () => {
      const f = mergeOnly();
      await f.ready();
      if (change === "head") f.remote.prHead = old;
      if (change === "text") f.remote.bodyDigest = digest("edit");
      if (change === "base") f.remote.prBase = old;
      if (change === "draft") f.remote.draft = true;
      if ((await f.dispatch(f.request("merge"))).receiptState !== "denied") expect.unreachable();
      if (f.store.grant?.state.tag !== "voided") expect.unreachable();
      if (f.sends.length !== 0) expect.unreachable();
      expect<unknown>(readChange(f.store.op).pullRequest).toStrictEqual(pull);
    });
  }

  it("a probe adopts a lost merge answer without a second send", async () => {
    const f = mergeOnly();
    await f.ready();
    const { mergePr } = f.host;
    f.host.mergePr = async (input) => {
      await mergePr(input);
      throw new Error("disconnected");
    };
    const { operationId, receiptState } = await f.dispatch(f.request("merge"));
    if (receiptState !== "uncertain") expect.unreachable();
    const proof = await f.probe("merge", "reconciling");
    if (!("variant" in proof && proof.variant === "present_matching")) expect.unreachable();
    await f.api["effect.reconcile.v1"]({
      operationId,
      stepId: "merge",
      scope: f.proposal.scope,
      variant: "probe",
      probeEvidenceRef: proof.evidenceRef,
      reconcileAttempt: 1,
    });
    if (f.sends.length !== 1) expect.unreachable();
    if (f.store.grant?.state.tag !== "consumed") expect.unreachable();
    if (broker.readShipment(f.store.op).completion?.mergedRevision !== merged) expect.unreachable();
    expect<unknown>(readChange(f.store.op).pullRequest).toStrictEqual({ ...pull, mergeRevision: merged });
  });

  it("a new approval still waits for the check that failed on this head", async () => {
    const f = mergeOnly();
    f.store.source.requiredChecks = [];
    await f.ready();
    f.remote.ci = "failed";
    if ((await f.dispatch(f.request("merge"))).receiptState !== "proposed") expect.unreachable();
    const wait = readChange(f.store.op).wait;
    const grant = f.store.grant;
    if (!grant) expect.unreachable();
    grant.state = { tag: "voided", cause: "revoked", scope: grant.state.scope };
    await f.ready();
    f.remote.facts.checks_on_head = {
      status: "known",
      checks: {
        headSha: head,
        overall: "green",
        entries: [{ name: "other", kind: "check_run", status: "completed", conclusion: "success" }],
      },
    };
    expect(await f.dispatch(f.request("merge"))).toMatchObject({
      receiptState: "proposed",
      recoveryRef: "ci_check_missing:test",
    });
    if (f.sends.length !== 0) expect.unreachable();
    if (!wait?.until) expect.unreachable();
    f.time.value = Date.parse(wait.until);
    delete f.remote.facts.checks_on_head;
    if ((await f.dispatch(f.request("merge"))).receiptState !== "denied") expect.unreachable();
  });

  it("a released merge alone closes itself after the base moves, and a join never closes a publication", async () => {
    for (const f of [publication(true), mergeOnly()]) {
      const merging = f.proposal.steps.length === 1;
      await f.ready();
      if (merging) {
        f.store.waitsUntil = new Date(f.time.value).toISOString();
        if ((await f.dispatch(f.request("merge"))).receiptState !== "proposed") expect.unreachable();
        f.store.waitsUntil = null;
        moveBase(f);
      } else {
        await f.send("push");
        f.remote.draft = true;
      }
      const request = f.request(merging ? "merge" : "pr");
      expect(await f.dispatch(request)).toMatchObject({
        receiptState: "denied",
        recoveryRef: merging ? "base_moved" : "operation_refused:pr_representation_changed",
      });
      f.remote.draft = false;
      const close = joinAfterPush(f, request);
      expect(f.store.op.plan.tag).toBe(merging ? "refused" : "needs_owner");
      expect(await close()).toBe(null);
    }
  });

  for (const step of ["merge", "pr"] as const) {
    it(`recovery settles a released ${step} but leaves an uncertain call with the owner`, async () => {
      for (const lost of [true, false]) {
        const f = step === "merge" ? mergeOnly() : publication(true);
        await f.ready();
        if (step === "pr") await f.send("push");
        if (lost) {
          f.host[step === "merge" ? "mergePr" : "updatePr"] = async () => {
            throw new Error("disconnected");
          };
        } else f.store.waitsUntil = new Date(f.time.value).toISOString();
        expect((await f.dispatch(f.request(step))).receiptState).toBe(lost ? "uncertain" : "proposed");
        f.host[step === "merge" ? "probeMerge" : "probePr"] = async () => ({
          ok: true,
          result: {
            variant: "present_conflicting",
            targetId: "org/repo#7",
            difference: { summary: "moved", mismatches: [{ field: "headSha", expected: head, actual: old }] },
            evidence: {
              probe: step === "merge" ? "pr_merged_at_sha" : "pr_matches_digest",
              headSha: old,
              observedAtMs: f.time.value,
            },
          },
        });
        const recover = () => broker.recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId);
        if (!lost) {
          const grant = f.store.grant;
          if (!grant) expect.unreachable();
          const rows = grant.rows;
          grant.rows = rows.filter((row) => row.state !== "released");
          expect(await recover()).toBe("needs_owner");
          if (!f.store.grant) expect.unreachable();
          f.store.grant.rows = rows;
        }
        expect(await recover()).toBe(lost ? "needs_owner" : "settled");
        expect(await recover()).toBe(lost ? "needs_owner" : "settled");
        expect(f.sends.length).toBe(step === "merge" ? 0 : 1);
      }
    });
  }

  it("only the final red check on the published change proves a failed merge", async () => {
    const f = mergeOnly();
    await f.ready();
    f.remote.ci = "failed";
    const waiting = f.request("merge");
    if ((await f.dispatch(waiting)).receiptState !== "proposed") expect.unreachable();
    f.time.value += 5 * 60_000;
    const request = f.request("merge");
    if ((await f.dispatch(request)).receiptState !== "denied") expect.unreachable();
    const key = {
      projectId: "project",
      itemId: "item",
      traversalId: "pass",
      operationId: request.operationId,
      approvalId: "approval",
      dispatchAttemptId: request.dispatchAttemptId,
    };
    const { op } = f.store;
    expect(f.store.grant?.rows).toStrictEqual([]);
    expect(broker.readFailedMerge(op, key)).toMatchObject({
      prNumber: 7,
      headRevision: head,
      baseRevision: base,
      representationDigest: f.remote.bodyDigest,
      checks: { overall: "failed" },
    });
    expect(broker.readFailedMerge(op, { ...key, dispatchAttemptId: waiting.dispatchAttemptId })).toBe(null);
    expect(broker.readFailedMerge({ ...op, source: { ...op.source, openPr: 8 } }, key)).toBe(null);
    expect(broker.readFailedMerge({ ...op, verifiedPrNumber: 8 }, key)).toBe(null);
    const repo = { ...op.source.repo, name: "other" };
    expect(broker.readFailedMerge({ ...op, source: { ...op.source, repo } }, key)).toBe(null);
  });

  it("an older approval still binds its original source when dispatch adds the path search", async () => {
    const f = publication();
    const published = { commits: [{ id: head, message: "Change" }], ticketNamed: [] };
    f.store.source.published = published;
    await f.ready();
    f.store.source.published = { ...published, privatePaths: [] };
    await f.send("push");
    expect(f.store.op.source.published).toStrictEqual(published);
    if (broker.readShipment(f.store.op).privatePaths !== null) expect.unreachable();
  });

  it("a fresh path finding stops a push approved before the search", async () => {
    const f = publication();
    const published = { commits: [{ id: head, message: "Change" }], ticketNamed: [] };
    f.store.source.published = published;
    await f.ready();
    f.store.source.published = { ...published, privatePaths: [{ place: "title" }] };
    const answer = await f.dispatch(f.request("push"));
    expect([answer.receiptState, answer.recoveryRef, f.sends.length]).toStrictEqual(["denied", "approval_outdated", 0]);
  });
});
