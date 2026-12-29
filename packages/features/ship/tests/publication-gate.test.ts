import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityContractError } from "@acharapakha/factory-contracts";
import { verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { planMerge, planPublication } from "../src/activities/index.ts";
import { base, completed, fixture, head, stage } from "./fixture.ts";

const published = { openPr: 17, expectedOldRevision: head };

async function ready(change: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(change);
  const diff = f.snapshot.evidence[0];
  assert.ok(diff && f.snapshot.summary);
  diff.ref.labels = f.snapshot.summary.labels;
  return f;
}

test("a publication pins its own answer even with the same request as shipping", async () => {
  const { store, snapshot, proposal } = await ready();
  const plan = store.run["gate.planPublication.v1"];
  const answer = await plan(stage);
  assert.deepEqual(answer, { variant: "planned", plan: planPublication(stage, snapshot.source) });
  store.source = { ...snapshot.source, ...published };
  assert.deepEqual(await plan(stage), answer);
  assert.deepEqual((await store.run["gate.planShip.v1"](stage)).proposal, proposal);
  assert.equal(store.records.size, 0);
});

test("private text, a failed ticket command and missing facts each withhold publication", async () => {
  const { store, snapshot } = await ready();
  const plan = (requestId: string) => store.run["gate.planPublication.v1"]({ ...stage, requestId });
  const no = { variant: "not_now" };
  assert.ok(snapshot.critical);
  snapshot.critical.ticketNamed = ["commit message"];
  assert.deepEqual(await plan("named"), no);
  snapshot.critical.ticketNamed = [];
  snapshot.critical.commands = [{ command: "test" }];
  assert.deepEqual(await plan("command"), no);
  snapshot.critical.commands = [];
  snapshot.source.textVisibility.body = "private";
  assert.deepEqual(await plan("body"), no);
  snapshot.source.textVisibility.body = "public";
  snapshot.critical.takenBack = "unknown";
  assert.deepEqual(await plan("history"), no);
  snapshot.critical.takenBack = false;
  const before = store.live;
  store.live = { ...store.live, checks_on_head: { status: "unknown", reason: "missing_permission" } };
  assert.deepEqual(await plan("unreadable"), no);
  store.live = before;
  snapshot.critical.files = [];
  assert.deepEqual(await plan("file"), no);
  assert.deepEqual(await (await fixture()).store.run["gate.planPublication.v1"](stage), no);
});

test("unreadable return history withholds publication and transient failures can retry", async () => {
  const { store } = await ready();
  const plan = store.run["gate.planPublication.v1"];
  store.readGate = async () => {
    throw new Error("unavailable");
  };
  await assert.rejects(plan(stage), /unavailable/);
  store.readGate = async () => {
    throw new ActivityContractError("invalid_request", "gate.assess.v1", ["automatic_return"]);
  };
  assert.deepEqual(await plan(stage), { variant: "not_now" });
});

test("a published head is never published again", async () => {
  const { store, snapshot } = await ready();
  store.source = { ...snapshot.source, ...published };
  assert.deepEqual(await store.run["gate.planPublication.v1"](stage), { variant: "not_now" });
});

test("only an open PR at this commit gets a merge alone", async () => {
  const { store, snapshot } = await ready();
  store.source = { ...snapshot.source, ...published };
  const request = { ...stage, requestId: "merge" };
  assert.deepEqual(await store.run["gate.planShip.v1"](request), planMerge(request, store.source));
  store.source.expectedOldRevision = base;
  const update = await store.run["gate.planShip.v1"]({ ...stage, requestId: "update" });
  assert.deepEqual(
    update.proposal.steps.map((s) => s.actionContract),
    ["git_push", "update_pr", "merge"],
  );
});

test("a single merge denied after withdrawal can be proposed for a new approval", async () => {
  const { snapshot, assess, input, store } = await ready(published);
  const first = await assess();
  assert.equal(first.variant, "owner_required");
  assert.ok(snapshot.operation && snapshot.critical);
  snapshot.critical.takenBack = true;
  const { proposal } = await store.run["gate.planShip.v1"]({ ...stage, requestId: "again" });
  snapshot.operation = { ...snapshot.operation, proposal, mergeDenied: true };
  const previousApprovalId = first.approvalScope.approvalId;
  const next = await assess({ ...input, previousApprovalId });
  assert.equal(next.variant, "owner_required");
  assert.notEqual(next.approvalScope.approvalId, previousApprovalId);
  assert.deepEqual(
    next.approvalScope.steps.map((step) => step.action),
    ["merge"],
  );
  for (const other of [await ready(), await publication()]) {
    assert.ok(other.snapshot.operation);
    other.snapshot.operation.mergeDenied = true;
    assert.partialDeepStrictEqual(await other.assess(), { variant: "failed", reasonCode: "inputs_unbound" });
  }
});

test("a planned merge denied before send reports a moved branch", async () => {
  const { snapshot, assess, store } = await ready(published);
  assert.ok(snapshot.operation);
  snapshot.operation.mergeDenied = true;
  store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: base } };
  assert.partialDeepStrictEqual(await assess(), { variant: "failed", reasonCode: "head_moved" });
});

test("unreadable checks before a single merge give the owner a missing CI finding", async () => {
  for (const reason of ["missing_permission", "truncated_checks", "timeout"] as const) {
    const { store, assess } = await ready(published);
    store.live = { ...store.live, checks_on_head: { status: "unknown", reason } };
    const result = await assess();
    assert.equal(result.variant, "owner_required");
    const assessment = store.records.get(result.assessmentRef)?.assessment;
    assert.equal(assessment?.ci, "missing");
    assert.ok(assessment.findings.some((f) => f.code === "evidence_missing" && f.subjects.includes("ci_result")));
  }
});

// The broker waits for the checks before it merges, and only its refusal of a red one can send the change back.
test("the merge of a published change can be put up for approval before its checks have ended", async () => {
  const none = { status: "unknown", reason: "unverified_404" } as const;
  for (const [overall, ci] of [
    ["green", "green"],
    ["pending", "deferred"],
    ["failed", "deferred"],
    [null, "deferred"],
  ] as const) {
    const { store, assess, snapshot, input } = await ready(published);
    const { proposal } = planMerge(stage, snapshot.source);
    assert.ok(snapshot.operation);
    snapshot.operation.proposal = proposal;
    input.operationKey = proposal.operationKey;
    snapshot.steps = snapshot.steps
      .filter((s) => s.stepId === "merge")
      .map((s) => ({ ...s, operationKey: proposal.operationKey }));
    const known = store.live.checks_on_head;
    store.live = {
      ...store.live,
      ref_state: { ...store.live.ref_state, status: "known", state: "present", sha: head },
      checks_on_head:
        overall === null
          ? none
          : {
              status: "known",
              checks: { ...(known.status === "known" ? known.checks : { entries: [] }), headSha: head, overall },
            },
    };
    const result = await assess();
    assert.equal(result.variant, "owner_required", `${overall}`);
    const record = store.records.get(result.assessmentRef);
    assert.equal(record?.assessment.ci, ci);
    // Otherwise every merge would need the owner until its checks have ended.
    assert.deepEqual(record?.mark?.hits, []);
  }
});

async function publication() {
  const f = await ready();
  const { snapshot, input } = f;
  const answer = await f.store.run["gate.planPublication.v1"](stage);
  assert.equal(answer.variant, "planned");
  const { proposal } = answer.plan;
  assert.ok(snapshot.operation);
  snapshot.operation.proposal = proposal;
  input.operationKey = proposal.operationKey;
  snapshot.steps = snapshot.steps.slice(0, 2).map((step) => ({ ...step, operationKey: proposal.operationKey }));
  return f;
}

test("publication keeps its head when a required queue tests it against the advanced target", async () => {
  const { assess, store } = await publication();
  store.moveBase();
  store.queueRule = { ok: true, value: { requiresMergeQueue: true } };
  const proposal = await store.run["gate.planPublication.v1"]({ ...stage, requestId: "advanced" });
  assert.equal(proposal.variant, "planned");
  const result = await assess();
  assert.equal(result.variant, "owner_required");
  assert.ok(result.approvalScope.steps.every((step) => step.artifactRevision === head));
  const branch = store.records.get(result.assessmentRef)?.facts?.branch;
  assert.ok(branch?.status === "observed");
  assert.equal(branch.headIncludesBase, false);
});

test("publication binds exactly push and PR and stores the critical mark", async () => {
  const { snapshot, store, assess, proposal } = await publication();
  assert.ok(snapshot.critical);
  snapshot.critical.paths = ["src/**"];
  const result = await assess();
  assert.equal(result.variant, "owner_required");
  assert.ok(verifyApprovalScopeDigest(result.approvalScope));
  assert.deepEqual(
    result.approvalScope.steps.map((s) => s.action),
    ["git_push", "open_pr"],
  );
  const record = store.records.get(result.assessmentRef);
  assert.deepEqual(
    record?.mark?.hits.map((h) => h.rule),
    ["project_path"],
  );
  assert.ok(record?.bundle?.items.some((i) => i.ref.kind === "critical_mark"));
  assert.ok(snapshot.operation);
  snapshot.source.branch = "other";
  assert.equal((await assess()).variant, "failed");
  snapshot.source.branch = "topic";
  snapshot.operation.proposal.steps.push(...proposal.steps.slice(-1));
  assert.equal((await assess()).variant, "failed");
});

test("publication evidence cannot approve or record the merge", async () => {
  const { store, assess, snapshot, input } = await publication();
  const result = await assess();
  assert.equal(result.variant, "owner_required");
  const record = store.records.get(result.assessmentRef);
  assert.ok(record?.bundle && snapshot.operation);
  const done = await completed(published);
  const { merge } = done;
  assert.deepEqual(
    merge.approval.scope.steps.map((s) => s.action),
    ["merge"],
  );
  assert.notEqual(merge.assessment.assessmentId, result.assessmentRef);
  assert.notEqual(merge.approval.scope.approvalId, result.approvalScope.approvalId);
  assert.notEqual(merge.approval.scope.evidenceDigest, result.approvalScope.evidenceDigest);
  assert.equal((await done.accept()).integrityDecisionRef, merge.approval.scope.approvalId);
  store.merge = {
    ...merge,
    assessment: record.assessment,
    bundle: record.bundle,
    approval: { tag: "consumed", scope: result.approvalScope },
  };
  const request = { ...done.input, approvalId: result.approvalScope.approvalId };
  await assert.rejects(store.run["gate.recordAccepted.v1"](request), /assessment/);
  store.merge = { ...store.merge, proposal: snapshot.operation.proposal, source: snapshot.source };
  await assert.rejects(
    store.run["gate.recordAccepted.v1"]({ ...request, operationKey: input.operationKey }),
    /ship plan/,
  );
  assert.equal(store.saved, null);
});
