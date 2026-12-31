import { describe, expect, it } from "bun:test";
import { ActivityContractError } from "@acharapakha/factory-contracts";
import { verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import { planMerge, planPublication } from "../src/activities/index.ts";
import { base, completed, fixture, head, stage } from "./fixture.ts";

const published = { openPr: 17, expectedOldRevision: head };

async function ready(change: Parameters<typeof fixture>[0] = {}) {
  const f = await fixture(change);
  const diff = f.snapshot.evidence[0];
  if (!(diff && f.snapshot.summary)) expect.unreachable();
  diff.ref.labels = f.snapshot.summary.labels;
  return f;
}

async function publication() {
  const f = await ready();
  const { snapshot, input } = f;
  const answer = await f.store.run["gate.planPublication.v1"](stage);
  if (answer.variant !== "planned") expect.unreachable();
  const { proposal } = answer.plan;
  if (!snapshot.operation) expect.unreachable();
  snapshot.operation.proposal = proposal;
  input.operationKey = proposal.operationKey;
  snapshot.steps = snapshot.steps.slice(0, 2).map((step) => ({ ...step, operationKey: proposal.operationKey }));
  return f;
}

describe("publication gate", () => {
  it("a publication pins its own answer even with the same request as shipping", async () => {
    const { store, snapshot, proposal } = await ready();
    const plan = store.run["gate.planPublication.v1"];
    const answer = await plan(stage);
    expect(answer).toStrictEqual({ variant: "planned", plan: planPublication(stage, snapshot.source) });
    store.source = { ...snapshot.source, ...published };
    expect(await plan(stage)).toStrictEqual(answer);
    expect((await store.run["gate.planShip.v1"](stage)).proposal).toStrictEqual(proposal);
    if (store.records.size !== 0) expect.unreachable();
  });

  it("private text, a failed ticket command and missing facts each withhold publication", async () => {
    const { store, snapshot } = await ready();
    const plan = (requestId: string) => store.run["gate.planPublication.v1"]({ ...stage, requestId });
    const no = { variant: "not_now" };
    if (!snapshot.critical) expect.unreachable();
    snapshot.critical.ticketNamed = ["commit message"];
    expect<unknown>(await plan("named")).toStrictEqual(no);
    snapshot.critical.ticketNamed = [];
    snapshot.critical.commands = [{ command: "test" }];
    expect<unknown>(await plan("command")).toStrictEqual(no);
    snapshot.critical.commands = [];
    snapshot.source.textVisibility.body = "private";
    expect<unknown>(await plan("body")).toStrictEqual(no);
    snapshot.source.textVisibility.body = "public";
    snapshot.critical.takenBack = "unknown";
    expect<unknown>(await plan("history")).toStrictEqual(no);
    snapshot.critical.takenBack = false;
    // The owner asked to see this version, so nothing of it goes out before their answer.
    snapshot.critical.sentBack = "look";
    expect<unknown>(await plan("look")).toStrictEqual(no);
    snapshot.critical.sentBack = false;
    const before = store.live;
    store.live = { ...store.live, checks_on_head: { status: "unknown", reason: "missing_permission" } };
    expect<unknown>(await plan("unreadable")).toStrictEqual(no);
    store.live = before;
    snapshot.critical.files = [];
    expect<unknown>(await plan("file")).toStrictEqual(no);
    expect<unknown>(await (await fixture()).store.run["gate.planPublication.v1"](stage)).toStrictEqual(no);
  });

  it("unreadable return history withholds publication and transient failures can retry", async () => {
    const { store } = await ready();
    const plan = store.run["gate.planPublication.v1"];
    store.readGate = async () => {
      throw new Error("unavailable");
    };
    await expect(plan(stage)).rejects.toThrow(/unavailable/);
    store.readGate = async () => {
      throw new ActivityContractError("invalid_request", "gate.assess.v1", ["automatic_return"]);
    };
    expect(await plan(stage)).toStrictEqual({ variant: "not_now" });
  });

  it("a published head is never published again", async () => {
    const { store, snapshot } = await ready();
    store.source = { ...snapshot.source, ...published };
    expect(await store.run["gate.planPublication.v1"](stage)).toStrictEqual({ variant: "not_now" });
  });

  it("only an open PR at this commit gets a merge alone", async () => {
    const { store, snapshot } = await ready();
    store.source = { ...snapshot.source, ...published };
    const request = { ...stage, requestId: "merge" };
    expect(await store.run["gate.planShip.v1"](request)).toStrictEqual(planMerge(request, store.source));
    store.source.expectedOldRevision = base;
    const update = await store.run["gate.planShip.v1"]({ ...stage, requestId: "update" });
    expect(update.proposal.steps.map((s) => s.actionContract)).toStrictEqual(["git_push", "update_pr", "merge"]);
  });

  it("a single merge denied after withdrawal can be proposed for a new approval", async () => {
    const { snapshot, assess, input, store } = await ready(published);
    const first = await assess();
    if (first.variant !== "owner_required") expect.unreachable();
    if (!(snapshot.operation && snapshot.critical)) expect.unreachable();
    snapshot.critical.takenBack = true;
    const { proposal } = await store.run["gate.planShip.v1"]({ ...stage, requestId: "again" });
    snapshot.operation = { ...snapshot.operation, proposal, mergeDenied: true };
    const previousApprovalId = first.approvalScope.approvalId;
    const next = await assess({ ...input, previousApprovalId });
    if (next.variant !== "owner_required") expect.unreachable();
    expect(next.approvalScope.approvalId).not.toBe(previousApprovalId);
    expect(next.approvalScope.steps.map((step) => step.action)).toStrictEqual(["merge"]);
    for (const other of [await ready(), await publication()]) {
      if (!other.snapshot.operation) expect.unreachable();
      other.snapshot.operation.mergeDenied = true;
      expect(await other.assess()).toMatchObject({ variant: "failed", reasonCode: "inputs_unbound" });
    }
  });

  it("a planned merge denied before send reports a moved branch", async () => {
    const { snapshot, assess, store } = await ready(published);
    if (!snapshot.operation) expect.unreachable();
    snapshot.operation.mergeDenied = true;
    store.live = { ...store.live, ref_state: { status: "known", state: "present", sha: base } };
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
  });

  it("unreadable checks before a single merge give the owner a missing CI finding", async () => {
    for (const reason of ["missing_permission", "truncated_checks", "timeout"] as const) {
      const { store, assess } = await ready(published);
      store.live = { ...store.live, checks_on_head: { status: "unknown", reason } };
      const result = await assess();
      if (result.variant !== "owner_required") expect.unreachable();
      const assessment = store.records.get(result.assessmentRef)?.assessment;
      if (assessment?.ci !== "missing") expect.unreachable();
      if (!assessment.findings.some((f) => f.code === "evidence_missing" && f.subjects.includes("ci_result")))
        expect.unreachable();
    }
  });

  // The broker waits for the checks before it merges, and only its refusal of a red one can send the change back.
  it("the merge of a published change can be put up for approval before its checks have ended", async () => {
    const none = { status: "unknown", reason: "unverified_404" } as const;
    for (const [overall, ci] of [
      ["green", "green"],
      ["pending", "deferred"],
      ["failed", "deferred"],
      [null, "deferred"],
    ] as const) {
      const { store, assess, snapshot, input } = await ready(published);
      const { proposal } = planMerge(stage, snapshot.source);
      if (!snapshot.operation) expect.unreachable();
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
      expect(result.variant, `${overall}`).toBe("owner_required");
      const record = store.records.get(result.assessmentRef);
      if (record?.assessment.ci !== ci) expect.unreachable();
      // Otherwise every merge would need the owner until its checks have ended.
      expect(record?.mark?.hits).toStrictEqual([]);
    }
  });

  it("publication requires a join when the target advances even with a required queue", async () => {
    const { assess, store } = await publication();
    store.moveBase();
    store.queueRule = { ok: true, value: { requiresMergeQueue: true } };
    const proposal = await store.run["gate.planPublication.v1"]({ ...stage, requestId: "advanced" });
    if (proposal.variant !== "not_now") expect.unreachable();
    expect(await assess()).toMatchObject({ variant: "failed", reasonCode: "head_moved" });
  });

  it("publication binds exactly push and PR and stores the critical mark", async () => {
    const { snapshot, store, assess, proposal } = await publication();
    if (!snapshot.critical) expect.unreachable();
    snapshot.critical.paths = ["src/**"];
    const result = await assess();
    if (result.variant !== "owner_required") expect.unreachable();
    if (!verifyApprovalScopeDigest(result.approvalScope)) expect.unreachable();
    expect(result.approvalScope.steps.map((s) => s.action)).toStrictEqual(["git_push", "open_pr"]);
    const record = store.records.get(result.assessmentRef);
    expect(record?.mark?.hits.map((h) => h.rule)).toStrictEqual(["project_path"]);
    if (!record?.bundle?.items.some((i) => i.ref.kind === "critical_mark")) expect.unreachable();
    if (!snapshot.operation) expect.unreachable();
    snapshot.source.branch = "other";
    if ((await assess()).variant !== "failed") expect.unreachable();
    snapshot.source.branch = "topic";
    snapshot.operation.proposal.steps.push(...proposal.steps.slice(-1));
    if ((await assess()).variant !== "failed") expect.unreachable();
  });

  it("publication evidence cannot approve or record the merge", async () => {
    const { store, assess, snapshot, input } = await publication();
    const result = await assess();
    if (result.variant !== "owner_required") expect.unreachable();
    const record = store.records.get(result.assessmentRef);
    if (!(record?.bundle && snapshot.operation)) expect.unreachable();
    const done = await completed(published);
    const { merge } = done;
    expect(merge.approval.scope.steps.map((s) => s.action)).toStrictEqual(["merge"]);
    expect(merge.assessment.assessmentId).not.toBe(result.assessmentRef);
    expect(merge.approval.scope.approvalId).not.toBe(result.approvalScope.approvalId);
    expect(merge.approval.scope.evidenceDigest).not.toBe(result.approvalScope.evidenceDigest);
    expect((await done.accept()).integrityDecisionRef).toBe(merge.approval.scope.approvalId);
    store.merge = {
      ...merge,
      assessment: record.assessment,
      bundle: record.bundle,
      approval: { tag: "consumed", scope: result.approvalScope },
    };
    const request = { ...done.input, approvalId: result.approvalScope.approvalId };
    await expect(store.run["gate.recordAccepted.v1"](request)).rejects.toThrow(/assessment/);
    store.merge = { ...store.merge, proposal: snapshot.operation.proposal, source: snapshot.source };
    await expect(store.run["gate.recordAccepted.v1"]({ ...request, operationKey: input.operationKey })).rejects.toThrow(
      /ship plan/,
    );
    if (store.saved !== null) expect.unreachable();
  });
});
