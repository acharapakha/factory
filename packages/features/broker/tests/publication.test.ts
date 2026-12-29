import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { StepDispatchRequest } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { ClosePrRequest } from "@acharapakha/factory-ports/code-host";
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
  assert.ok(merge);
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
  assert.equal(answer.receiptState, "observed");
  assert.deepEqual(await f.dispatch(request), answer);
  assert.equal(f.sends.length, 2);
  const proof = await f.probe("pr");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  assert.equal(f.store.op.plan.tag, "complete");
  assert.equal(broker.readPublication(f.store.op)?.baseRevision, base);
}

test("the ended-item sweep closes a completed publication once and keeps its branch", async () => {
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
      assert.deepEqual(request, {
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
  assert.equal(await recover(), "settled");
  assert.equal(closed, 0);
  unreadable = false;
  assert.equal(await recover(), "settled");
  assert.equal(await recover(), "settled");
  assert.equal(closed, 1);
  assert.equal(f.remote.ref, head);
});

test("the sweep leaves delivered, running and uncertain shipments alone", async () => {
  for (const status of ["delivered", "running", "uncertain"] as const) {
    const f = status === "running" ? publication() : fixture();
    await f.ready();
    await f.send("push");
    await f.send("pr");
    const close = mock.fn(f.host.closePr);
    f.host.closePr = close;
    if (status === "uncertain") {
      f.host.mergePr = async () => {
        throw new Error("disconnected");
      };
      assert.equal((await f.dispatch(f.request("merge"))).receiptState, "uncertain");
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
    if (status === "running") await assert.rejects(recover(), /item_not_ended/);
    else assert.equal(await recover(), status === "uncertain" ? "pending" : "settled");
    assert.equal(close.mock.callCount(), 0, status);
  }
});

test("cleanup skips existing pull requests and changed or already merged heads", async () => {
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
    const close = mock.fn(f.host.closePr);
    f.host.closePr = close;
    assert.equal(await broker.recoverShipment({ ...f.deps, endedItems: f.store }, f.store.op.operationId), "settled");
    assert.equal(close.mock.callCount(), 0, status);
  }
});

// Why: the push needs the approved base, but once verified it must be possible to publish that exact head.
test("a moved target stops the publication push but lets a verified push open its pull request", async () => {
  const before = publication();
  await before.ready();
  moveBase(before);
  assert.partialDeepStrictEqual(await before.dispatch(before.request("push")), {
    receiptState: "denied",
    recoveryRef: "base_moved",
  });
  assert.equal(before.sends.length, 0);

  const after = publication();
  await moveAfterPush(after);
  await finishPublication(after);
});

function joinAfterPush(f: ReturnType<typeof fixture>, request: StepDispatchRequest) {
  const { projectId, itemId, traversalId } = request.scope;
  assert.ok(itemId && traversalId && request.approval);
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

// Why: a join after a push needs a proved pull request and a refusal of the merge under the old approval.
for (const existing of [false, true]) {
  test(`a three-step delivery ${existing ? "updates" : "opens"} its pull request after a move and stops at merge`, async () => {
    const f = fixture(existing);
    await moveAfterPush(f);
    f.remote.prBase = advanced;
    await f.send("pr");
    const request = f.request("merge");
    assert.partialDeepStrictEqual(await f.dispatch(request), {
      receiptState: "denied",
      recoveryRef: "base_moved",
    });
    assert.equal(f.sends.length, 2);
    assert.partialDeepStrictEqual(f.sends[1], existing ? { prNumber: 7 } : { operationId: request.operationId });
    assert.equal(broker.readShipment(f.store.op).completion, null);

    const close = joinAfterPush(f, request);
    const proof = await close();
    assert.deepEqual(proof, {
      headRevision: head,
      baseSha: advanced,
      prNumber: 7,
      representationDigest: f.remote.bodyDigest,
    });
    f.remote.prBase = base;
    assert.deepEqual(await close(), proof);
  });
}

// Why: the pull request may still show the approved base when the target has moved.
test("a publication can update a pull request still showing the approved base", async () => {
  const f = publication(true);
  await moveAfterPush(f);
  await finishPublication(f);
});

// Why: the host may have refreshed the pull request already. Only the same reading proves its new base.
test("a publication accepts the live pull request base and refuses an unrelated one", async () => {
  const other = publication(true);
  await moveAfterPush(other);
  other.remote.prBase = old;
  assert.equal((await other.dispatch(other.request("pr"))).receiptState, "denied");
  assert.equal(other.sends.length, 1);

  const f = publication(true);
  f.store.source.previousBaseSha = old;
  await moveAfterPush(f);
  f.remote.prBase = old;
  assert.equal((await f.dispatch(f.request("pr"))).recoveryRef, "host_unreadable");
  f.remote.prBase = advanced;
  await finishPublication(f);
});

test("a required queue lets publication push only the approved head after the target advances", async () => {
  for (const change of [
    "advance",
    "foreign",
    "absent",
    "rewrite",
    "edited_pr",
    "unreadable",
    "timeout",
    "ancestry_timeout",
  ] as const) {
    const f = publication(change === "edited_pr");
    f.host.mergeRule = async () => ({
      ok: true,
      value: {
        requiresMergeQueue:
          change === "unreadable"
            ? { status: "unknown", reason: "missing_permission" }
            : change === "timeout"
              ? { status: "unknown", reason: "timeout" }
              : true,
      },
    });
    f.host.includesCommit = async (_repo, branch, before, after) => {
      assert.deepEqual([branch, before, after], ["main", base, advanced]);
      return change === "ancestry_timeout" ? null : change !== "rewrite";
    };
    await f.ready();
    moveBase(f);
    if (change === "foreign") f.remote.ref = old;
    if (change === "absent") f.remote.facts.base_ref = { status: "known", state: "absent" };
    if (change === "edited_pr") {
      f.remote.prBase = advanced;
      f.remote.bodyDigest = digest("edited");
    }
    if (change === "advance") {
      await f.send("push");
      assert.partialDeepStrictEqual(f.sends[0], { headSha: head, expectedOldSha: null });
      await finishPublication(f);
    } else {
      const result = await f.dispatch(f.request("push"));
      if (change === "timeout" || change === "ancestry_timeout")
        assert.partialDeepStrictEqual(result, { receiptState: "proposed", recoveryRef: "host_unreadable" });
      else assert.equal(result.receiptState, "denied");
      assert.equal(f.sends.length, 0);
    }
  }
});

// Why: a move during the connector's last read cannot turn a temporary failure into a final refusal.
test("a publication waits when the connector cannot read the pull request and the target moves", async () => {
  const f = publication(true);
  await f.ready();
  await f.send("push");
  const { updatePr } = f.host;
  f.host.updatePr = async () => {
    moveBase(f);
    return { ok: false, error: { kind: "precondition_failed", reason: "host_unreadable", expected: "a", actual: "b" } };
  };
  assert.partialDeepStrictEqual(await f.dispatch(f.request("pr")), {
    receiptState: "proposed",
    recoveryRef: "host_unreadable",
  });
  assert.equal(f.sends.length, 1);
  f.host.updatePr = updatePr;
  await finishPublication(f);
});

test("opening or updating a pull request completes publication only after both proofs", async () => {
  for (const existing of [false, true]) {
    const f = publication(existing);
    await f.ready();
    await f.send("push");
    assert.equal((await f.dispatch(f.request("pr"))).receiptState, "observed");
    assert.equal(broker.readPublication(f.store.op), null);
    await f.probe("pr");
    assert.equal(f.store.op.plan.tag, "complete");
    assert.deepEqual(
      f.store.grant?.rows.map((r) => r.state),
      ["consumed", "consumed"],
    );
    assert.equal(broker.readShipment(f.store.op).completion, null);
    assert.deepEqual(readChange(f.store.op).pullRequest, pull);
    assert.deepEqual(broker.readPublication(f.store.op), {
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

// Recreate the old stored tuple independently of the broker's current calculation.
function oldBinding(op: broker.BrokerOperation) {
  const triggers_executor = { status: "known", triggeredJobs: [], workflowDigest: digest("workflows") };
  const steps = op.steps.map(({ action, destination, facts, live }) => {
    assert.ok(live);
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

test("a stored update still proves publication under its original workflow and previous text digests", async () => {
  const f = publication(true);
  await f.ready();
  await f.send("push");
  await f.send("pr");
  const { op } = f.store;
  const proof = broker.readPublication(op);
  assert.ok(proof);
  oldBinding(op);
  assert.deepEqual(broker.readPublication(op), proof);
  const live = op.steps[1]?.live;
  assert.ok(live?.pr_state.status === "known");
  const previous = live.pr_state;
  Object.assign(live, { pr_state: { ...previous, pr: { ...previous.pr, representationDigest: digest("edited") } } });
  assert.equal(broker.readPublication(op), null);
  Object.assign(live, { pr_state: previous, triggers_executor: { status: "unknown", reason: "timeout" } });
  assert.equal(broker.readPublication(op), null);
});

test("a waiting merge with an old approval asks again before spending a use", async () => {
  const f = mergeOnly();
  await f.propose();
  oldBinding(f.store.op);
  const approval = f.store.approve();
  const request = f.request("merge");
  const answer = await f.dispatch(request);
  assert.partialDeepStrictEqual(answer, { receiptState: "denied", recoveryRef: "approval_withdrawn" });
  assert.deepEqual(await f.dispatch(request), answer);
  assert.equal(f.store.grant?.state.tag, "voided");
  assert.deepEqual(f.store.grant?.rows, []);
  assert.deepEqual(f.sends, []);
  await f.propose();
  assert.notEqual(f.store.op.bindingDigest, approval.bindingDigest);
  f.store.approve();
  await f.send("merge");
});

test("a verified push and pull request cannot spend an old combined approval on a merge", async () => {
  const f = fixture();
  await f.ready();
  await f.send("push");
  await f.send("pr");
  oldBinding(f.store.op);
  const { rows } = f.store.grant ?? {};
  f.store.approve();
  assert.ok(f.store.grant && rows);
  f.store.grant.rows = rows;
  assert.partialDeepStrictEqual(await f.dispatch(f.request("merge")), {
    receiptState: "denied",
    recoveryRef: "approval_outdated",
  });
  assert.equal(f.store.grant?.state.tag, "voided");
  assert.deepEqual(f.store.grant.rows, rows);
  assert.equal(f.sends.length, 2);
});

test("inconsistent records and complete shipments cannot prove publication", async () => {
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
    assert.equal(broker.readPublication(bad), null);
});

test("a merge uses the published text and its own single approved use", async () => {
  const f = mergeOnly();
  await f.ready();
  assert.deepEqual(readChange(f.store.op).pullRequest, pull);
  const request = f.request("merge");
  const answer = await f.dispatch(request);
  assert.equal(answer.receiptState, "observed");
  assert.deepEqual(await f.dispatch(request), answer);
  await f.probe("merge");
  assert.equal(f.store.op.plan.tag, "complete");
  assert.equal(f.store.grant?.state.tag, "consumed");
  assert.deepEqual(f.reservations, ["reserved"]);
  assert.partialDeepStrictEqual(f.sends, [
    {
      prNumber: 7,
      expectedPrRepresentationDigest: f.remote.bodyDigest,
      expectedHeadSha: head,
      expectedBaseSha: base,
      expectedBaseRef: "main",
    },
  ]);
  assert.deepEqual(readChange(f.store.op).pullRequest, { ...pull, mergeRevision: merged });
});

test("even with the same binding a publication approval has no merge step", async () => {
  const p = publication();
  await p.ready();
  const f = mergeOnly();
  await f.propose();
  const approval = p.request("pr").approval;
  assert.ok(approval && p.store.grant);
  f.store.grant = { ...p.store.grant, bindingDigest: f.store.op.bindingDigest };
  assert.equal((await f.dispatch({ ...f.request("merge"), approval })).receiptState, "denied");
  assert.deepEqual(f.store.grant.rows, []);
  assert.equal(f.sends.length, 0);
  f.store.approve();
  await f.send("merge");
});

test("a merge requires the published head and an existing pull request", async () => {
  const f = mergeOnly();
  f.store.source.expectedOldRevision = f.remote.ref = old;
  await assert.rejects(f.propose());
  f.store.source.openPr = null;
  delete f.store.source.expectedPreviousRepresentationDigest;
  f.store.source.expectedOldRevision = f.remote.ref = head;
  await assert.rejects(f.propose());
});

// The gate reads the target branch itself. Refusing here would end the ticket, where a join only has to go on.
test("a target branch that moved after the publication is left for the gate to find", async () => {
  const f = mergeOnly();
  f.remote.prBase = old;
  assert.equal((await f.propose()).disposition, "allowed");
});

test("a publication cannot include a merge", async () => {
  const f = fixture();
  f.proposal.effectClass = "open_pr";
  await assert.rejects(f.propose());
});

for (const change of ["head", "text", "base", "draft"]) {
  test(`a changed ${change} stops a merge after approval`, async () => {
    const f = mergeOnly();
    await f.ready();
    if (change === "head") f.remote.prHead = old;
    if (change === "text") f.remote.bodyDigest = digest("edit");
    if (change === "base") f.remote.prBase = old;
    if (change === "draft") f.remote.draft = true;
    assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied");
    assert.equal(f.store.grant?.state.tag, "voided");
    assert.equal(f.sends.length, 0);
    assert.deepEqual(readChange(f.store.op).pullRequest, pull);
  });
}

test("a probe adopts a lost merge answer without a second send", async () => {
  const f = mergeOnly();
  await f.ready();
  const { mergePr } = f.host;
  f.host.mergePr = async (input) => {
    await mergePr(input);
    throw new Error("disconnected");
  };
  const { operationId, receiptState } = await f.dispatch(f.request("merge"));
  assert.equal(receiptState, "uncertain");
  const proof = await f.probe("merge", "reconciling");
  assert.ok("variant" in proof && proof.variant === "present_matching");
  await f.api["effect.reconcile.v1"]({
    operationId,
    stepId: "merge",
    scope: f.proposal.scope,
    variant: "probe",
    probeEvidenceRef: proof.evidenceRef,
    reconcileAttempt: 1,
  });
  assert.equal(f.sends.length, 1);
  assert.equal(f.store.grant?.state.tag, "consumed");
  assert.equal(broker.readShipment(f.store.op).completion?.mergedRevision, merged);
  assert.deepEqual(readChange(f.store.op).pullRequest, { ...pull, mergeRevision: merged });
});

test("a new approval still waits for the check that failed on this head", async () => {
  const f = mergeOnly();
  f.store.source.requiredChecks = [];
  await f.ready();
  f.remote.ci = "failed";
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "proposed");
  const wait = readChange(f.store.op).wait;
  const grant = f.store.grant;
  assert.ok(grant);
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
  assert.partialDeepStrictEqual(await f.dispatch(f.request("merge")), {
    receiptState: "proposed",
    recoveryRef: "ci_check_missing:test",
  });
  assert.equal(f.sends.length, 0);
  assert.ok(wait?.until);
  f.time.value = Date.parse(wait.until);
  delete f.remote.facts.checks_on_head;
  assert.equal((await f.dispatch(f.request("merge"))).receiptState, "denied");
});

test("a released merge alone closes itself after the base moves, and a join never closes a publication", async () => {
  for (const f of [publication(true), mergeOnly()]) {
    const merging = f.proposal.steps.length === 1;
    await f.ready();
    if (merging) {
      f.store.waitsUntil = new Date(f.time.value).toISOString();
      assert.equal((await f.dispatch(f.request("merge"))).receiptState, "proposed");
      f.store.waitsUntil = null;
      moveBase(f);
    } else {
      await f.send("push");
      f.remote.draft = true;
    }
    const request = f.request(merging ? "merge" : "pr");
    assert.partialDeepStrictEqual(await f.dispatch(request), {
      receiptState: "denied",
      recoveryRef: merging ? "base_moved" : "approval_outdated",
    });
    f.remote.draft = false;
    const close = joinAfterPush(f, request);
    assert.equal(f.store.op.plan.tag, merging ? "refused" : "in_progress");
    assert.equal(await close(), null);
  }
});

for (const step of ["merge", "pr"] as const) {
  test(`recovery settles a released ${step} but leaves an uncertain call with the owner`, async () => {
    for (const lost of [true, false]) {
      const f = step === "merge" ? mergeOnly() : publication(true);
      await f.ready();
      if (step === "pr") await f.send("push");
      if (lost) {
        f.host[step === "merge" ? "mergePr" : "updatePr"] = async () => {
          throw new Error("disconnected");
        };
      } else f.store.waitsUntil = new Date(f.time.value).toISOString();
      assert.equal((await f.dispatch(f.request(step))).receiptState, lost ? "uncertain" : "proposed");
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
        assert.ok(grant);
        const rows = grant.rows;
        grant.rows = rows.filter((row) => row.state !== "released");
        assert.equal(await recover(), "needs_owner");
        assert.ok(f.store.grant);
        f.store.grant.rows = rows;
      }
      assert.equal(await recover(), lost ? "needs_owner" : "settled");
      assert.equal(await recover(), lost ? "needs_owner" : "settled");
      assert.equal(f.sends.length, step === "merge" ? 0 : 1);
    }
  });
}

test("only the final red check on the published change proves a failed merge", async () => {
  const f = mergeOnly();
  await f.ready();
  f.remote.ci = "failed";
  const waiting = f.request("merge");
  assert.equal((await f.dispatch(waiting)).receiptState, "proposed");
  f.time.value += 5 * 60_000;
  const request = f.request("merge");
  assert.equal((await f.dispatch(request)).receiptState, "denied");
  const key = {
    projectId: "project",
    itemId: "item",
    traversalId: "pass",
    operationId: request.operationId,
    approvalId: "approval",
    dispatchAttemptId: request.dispatchAttemptId,
  };
  const { op } = f.store;
  assert.deepEqual(f.store.grant?.rows, []);
  assert.partialDeepStrictEqual(broker.readFailedMerge(op, key), {
    prNumber: 7,
    headRevision: head,
    baseRevision: base,
    representationDigest: f.remote.bodyDigest,
    checks: { overall: "failed" },
  });
  assert.equal(broker.readFailedMerge(op, { ...key, dispatchAttemptId: waiting.dispatchAttemptId }), null);
  assert.equal(broker.readFailedMerge({ ...op, source: { ...op.source, openPr: 8 } }, key), null);
  assert.equal(broker.readFailedMerge({ ...op, verifiedPrNumber: 8 }, key), null);
  const repo = { ...op.source.repo, name: "other" };
  assert.equal(broker.readFailedMerge({ ...op, source: { ...op.source, repo } }, key), null);
});

test("an older approval still binds its original source when dispatch adds the path search", async () => {
  const f = publication();
  const published = { commits: [{ id: head, message: "Change" }], ticketNamed: [] };
  f.store.source.published = published;
  await f.ready();
  f.store.source.published = { ...published, privatePaths: [] };
  await f.send("push");
  assert.deepEqual(f.store.op.source.published, published);
  assert.equal(broker.readShipment(f.store.op).privatePaths, null);
});

test("a fresh path finding stops a push approved before the search", async () => {
  const f = publication();
  const published = { commits: [{ id: head, message: "Change" }], ticketNamed: [] };
  f.store.source.published = published;
  await f.ready();
  f.store.source.published = { ...published, privatePaths: [{ place: "title" }] };
  const answer = await f.dispatch(f.request("push"));
  assert.deepEqual([answer.receiptState, answer.recoveryRef, f.sends.length], ["denied", "approval_outdated", 0]);
});
