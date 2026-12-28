import assert from "node:assert/strict";
import { test } from "node:test";
import type { Labels, RequestIdentity } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import * as db from "@acharapakha/factory-platform-db";
import {
  clean,
  type LiveProject,
  openOwner,
  openProject,
  startRun,
  untrusted,
} from "@acharapakha/factory-platform-db/live-run";
import { aTurnCommit, testChannelRules as rules } from "@acharapakha/factory-testkit";

const baseRevision = "a".repeat(40);
const headRevision = "b".repeat(40);
const plan = {
  requestHandle: "split",
  parts: [
    { objective: "Check the change", paths: ["tests"] },
    { objective: "Explain it", paths: ["docs"] },
  ],
};
const accepted = { reason: "accepted", provider: "local", reviewer: null, timeLimitMs: 1200 } as const;
const refused = { reason: "helper_limit", limit: 1 } as const;

interface Change extends Pick<Parameters<typeof db.commitTurn>[2], "report" | "research"> {
  readonly fail?: boolean;
  readonly labels?: Labels;
  readonly turnLabels?: Labels;
  readonly diff?: string;
  readonly exitCode?: number;
}
async function writer(
  project: LiveProject,
  name: string,
  head = headRevision,
  traversal = "first",
  launch: Parameters<typeof startRun>[2] = { writing: baseRevision },
) {
  const { context: ctx, asOwner } = project;
  const { logicalTurn, fence, runId, itemId } = await startRun(project, name, {
    item: "one",
    traversal,
    ...launch,
  });
  const batchId = `batch-${name}`;
  const checkpointId = `checkpoint-${name}`;
  const input = { logicalTurn, fence };
  await db.bindBatch(
    ctx,
    input,
    {
      logicalTurn,
      batchId,
      variant: "objective_only",
      objectiveRef: "objective",
      possiblySeen: false,
      refused: [],
    },
    rules,
    digest("objective"),
  );
  const stage = (value = plan) => db.stageDelegation(ctx, input, { plan: value, admissionRef: "admitted" }, rules);
  const journalId = `journal-${digest(name).slice(7)}`;
  const final = { itemId, traversalId: `traversal-${traversal}`, runId, headRevision: head, journalId };
  const commit = (
    stagedRequests: RequestIdentity[],
    change = false,
    { fail = false, labels = clean, turnLabels = clean, diff = "diff", exitCode, report, research }: Change = {},
  ) => {
    const command = aTurnCommit({
      ...input,
      batchId,
      checkpointId,
      journalRef: journalId,
      stagedRequestIds: stagedRequests,
    });
    return db.commitTurn(
      ctx,
      command,
      {
        labels: turnLabels,
        ...(report && { report }),
        ...(research && { research }),
        resultRef: journalId,
        completion: {
          ...input,
          variant: "completed",
          journalRef: journalId,
          journalDigest: digest(checkpointId),
          usageRef: "usage",
          consumedDeliveryIds: [],
          stagedRequests,
          turnOutcome: "result",
          failureObservations: [],
          stopReason: "end",
          ...(change && { wipCommit: head }),
        },
        ...(change && {
          summary: {
            repository: "repo",
            baseRevision,
            headRevision: head,
            truncated: false,
            files: [],
            diffRef: "diff",
            diffDigest: digest(diff),
            commitCount: 1,
            labels,
            ...(exitCode !== undefined && {
              checks: [{ command: "node --test tests/new.test.ts", end: { variant: "exited", exitCode } }],
            }),
          },
        }),
        ...(fail && { intents: [{ kind: "wake", topic: "", eventId: "" }] }),
      },
      rules,
    );
  };
  // Stand in for the later run transition. A checkpoint alone does not close the run.
  const complete = () =>
    asOwner(
      `update public.run_fences set run_state='{"tag":"completed"}'::jsonb || jsonb_build_object('runId',run_id),terminal=true where run_id=$1`,
      [runId],
    );
  const read = () => db.readTogether(ctx, (r) => r.delegation(runId));
  return { stage, commit, read, complete, final, input, checkpointId };
}

test("only the selected plan appears with the writer's checkpoint, without posting mail", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const { stage, commit, read, input, final } = await writer(project, "planner");
  const mail = await db.stageMessage(
    ctx,
    input,
    { tool: "pipeline_send", inputDigest: digest("mail"), proposalRef: "note", admissionRef: "yes" },
    rules,
  );
  const staged = await stage();
  assert.notDeepEqual(staged.requestIdentity, mail.requestIdentity);
  assert.equal(staged.inputDigest, digest(plan));
  assert.deepEqual(await stage(), staged);
  await assert.rejects(stage({ ...plan, parts: plan.parts.slice(1) }), /IDEMPOTENCY_CONFLICT/);
  const selected = [staged.requestIdentity];
  assert.equal(await read(), null);
  await assert.rejects(commit(selected, true, { fail: true }), /invalid/i);
  assert.equal(await read(), null);
  const saved = await commit(selected, true);
  assert.deepEqual(saved.postedMessageIds, []);
  assert.deepEqual(await commit(selected, true), saved);
  await assert.rejects(commit([], true), /IDEMPOTENCY_CONFLICT/);
  const published = await read();
  assert.ok(published);
  assert.deepEqual(published.identity, staged.requestIdentity);
  assert.deepEqual(published.plan, plan);
  assert.deepEqual(published.head, { headRevision, journalId: final.journalId });
  await assert.rejects(stage(), /attempt_superseded/);
  const { logicalTurn, publicationSlot } = staged.requestIdentity;
  const direct = (scope: LiveProject) =>
    scope.asOwner("select public.published_delegation($1,$2,$3) as plan", [
      logicalTurn.assignmentId,
      logicalTurn.logicalTurnSeq,
      publicationSlot,
    ]);
  assert.deepEqual(await direct(project), [{ plan }]);
  assert.deepEqual(await direct(await openProject(t)), [{ plan: null }]);
  // Forced row security alone would pass the foreign read even if the routine lost its own scope check.
  const [routine] = await project.asOwner(
    "select prosrc from pg_proc where oid='public.published_delegation(text,bigint,bigint)'::regprocedure",
  );
  assert.match(String(routine?.prosrc), /p\.project_id\s*=\s*current_setting\('app\.project_id'\)::uuid/);
  const omitted = await writer(project, "omitted");
  await omitted.stage();
  await omitted.commit([]);
  assert.equal(await omitted.read(), null);
});

test("an owner remark turns the selected request into an abandoned slot", async (t) => {
  const project = await openProject(t);
  const { stage, commit, read, final, input, checkpointId } = await writer(project, "interrupted");
  const staged = await stage();
  const { context: owner } = await openOwner(project);
  await db.postRemark(owner, {
    commandId: "remark",
    operationName: "SubmitSteer",
    target: final.itemId,
    originalSchemaId: "urn:factory:work:SubmitSteer:1",
    servingBuild: "test",
    causation: { variant: "root", correlationId: "remark" },
    preconditions: { expectedRevision: "0" },
    payload: {
      variant: "direct",
      text: "Change the plan",
      reviewedThrough: 0,
      target: { variant: "run", runId: final.runId },
    },
  });
  await commit([staged.requestIdentity], true);
  const outcome = await db.readTurn(project.context, { logicalTurn: input.logicalTurn, checkpointId });
  assert.equal(outcome.restart, true);
  assert.equal(await read(), null);
  assert.deepEqual(await project.asOwner("select request->>'state' as state from public.staged_messages"), [
    { state: "abandoned" },
  ]);
});

test("a pause accepts finished work on the same traversal but refuses a new session", async (t) => {
  const project = await openProject(t);
  const { context: ctx, asOwner } = project;
  const planner = await writer(project, "planner");
  const staged = await planner.stage();
  await asOwner("update public.items_projection set status='paused'");
  await planner.commit([staged.requestIdentity]);
  await planner.complete();
  const request = await planner.read();
  assert.ok(request);
  assert.deepEqual(await db.recordDelegationDecision(ctx, request, accepted), accepted);
  await assert.rejects(writer(project, "early"), { code: "stale_revision", final: true });
  await asOwner("update public.items_projection set status='running'");
  const helper = await writer(project, "helper");
  await asOwner("update public.items_projection set status='paused'");
  await helper.commit([], true);
  await helper.complete();
  await db.recordDelegationEnd(ctx, request, 0, { outcome: "done", reportRef: "report" });
  assert.equal((await planner.read())?.ends.length, 1);
});

test("a writer that finishes a plan after its traversal ends gets a final stale refusal", async (t) => {
  const project = await openProject(t);
  const { stage, commit, read } = await writer(project, "late");
  const staged = await stage();
  await project.asOwner('update public.items_projection set route=\'[{"stageId":"build","traversalId":"next"}]\'');
  await assert.rejects(commit([staged.requestIdentity]), { code: "stale_revision", final: true });
  assert.equal(await read(), null);
});

test("decision retries keep the first answer and parts finish once in plan order", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const { stage, commit, complete, read } = await writer(project, "plan");
  await commit([(await stage()).requestIdentity]);
  const request = await read();
  assert.ok(request);
  assert.deepEqual(request.head, { headRevision: baseRevision });
  await assert.rejects(db.recordDelegationDecision(ctx, request, accepted), /stale_revision/);
  await complete();
  await assert.rejects(
    db.recordDelegationDecision(ctx, { ...request, inputDigest: digest("different") }, accepted),
    /IDEMPOTENCY_CONFLICT/,
  );
  assert.deepEqual(await db.recordDelegationDecision(ctx, request, accepted), accepted);
  assert.deepEqual(await db.recordDelegationDecision(ctx, request, refused), accepted);
  const end = { outcome: "done", reportRef: "report" } as const;
  const failed = { outcome: "out_of_scope" } as const;
  await assert.rejects(db.recordDelegationEnd(ctx, request, 1, failed), /invalid_request/);
  await db.recordDelegationEnd(ctx, request, 0, end);
  await db.recordDelegationEnd(ctx, request, 1, failed);
  await db.recordDelegationEnd(ctx, request, 0, end);
  await assert.rejects(db.recordDelegationEnd(ctx, request, 0, failed), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(db.recordDelegationEnd(ctx, request, 2, end), /invalid_request/);
  assert.deepEqual((await read())?.ends, [end, failed]);
  const next = await writer(project, "next");
  await next.commit([(await next.stage()).requestIdentity]);
  await next.complete();
  const second = await next.read();
  assert.ok(second);
  assert.deepEqual(await db.recordDelegationDecision(ctx, second, refused), refused);
  assert.deepEqual(await db.recordDelegationDecision(ctx, second, accepted), refused);
  await assert.rejects(db.recordDelegationEnd(ctx, second, 0, end), /invalid_request/);
});

test("a closing writer can keep the helper's head with joined labels and exact turn replays", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const helper = await writer(project, "helper");
  const first = { labels: untrusted("helper"), exitCode: 0 };
  const original = await helper.commit([], true, first);
  const closing = await writer(project, "closing");
  // The same command can end differently in another sandbox. That must not cost the finished work.
  const last = { labels: { ...untrusted("writer"), sensitive: true, sSources: ["report"] }, exitCode: 1 };
  await assert.rejects(closing.commit([], true, { ...last, diff: "changed" }), /IDEMPOTENCY_CONFLICT/);
  const saved = await closing.commit([], true, last);
  const { itemId, runId, journalId } = closing.final;
  const labels = rules.joinLabels(first.labels, last.labels);
  assert.deepEqual(
    await project.asOwner("select public.raise_summary_labels($1,$2,$3,$4,$5) as raised", [
      itemId,
      headRevision,
      closing.final.traversalId,
      Buffer.alloc(32),
      JSON.stringify(last.labels),
    ]),
    [{ raised: false }],
  );
  const stored = await db.readChangeSummary(ctx, itemId, headRevision);
  assert.deepEqual([stored?.labels, stored?.checks?.[0]?.end], [labels, { variant: "exited", exitCode: 0 }]);
  assert.deepEqual(await helper.commit([], true, first), original);
  await helper.complete();
  assert.deepEqual(await closing.commit([], true, last), saved);
  await assert.rejects(closing.commit([], true, { labels }), /IDEMPOTENCY_CONFLICT/);
  await assert.rejects(closing.commit([]), /IDEMPOTENCY_CONFLICT/);
  await closing.complete();
  await project.asOwner("update public.items_projection set status='paused'");
  assert.deepEqual(await db.recordStageFinal(ctx, closing.final, rules), { runId, headRevision, journalId });
});

// A report-only helper reaches the gate through the completed checkpoint even without a change summary.
for (const exposed of [false, true])
  test(`the closing change inherits ${exposed ? "both helper inputs" : "no source from a clean helper"}`, async (t) => {
    const project = await openProject(t);
    const { context } = project;
    const planner = await writer(project, "planner");
    await planner.commit([(await planner.stage()).requestIdentity]);
    await planner.complete();
    const helper = await writer(project, "helper", headRevision, "first", {
      writing: baseRevision,
      helper: { variant: "helper", parentRunId: planner.final.runId, partIndex: 0, allowedPaths: ["tests"] },
    });
    if (exposed)
      await db.readRunEvidence(context, helper.input.fence, () => ({ value: null, labels: untrusted("stored") }));
    const bytes = Buffer.from("Checked");
    const report = { digest: digestBytes(bytes), size: bytes.length };
    const turnLabels = exposed ? untrusted("turn") : clean;
    const expected = exposed ? rules.joinLabels(turnLabels, untrusted("stored")) : clean;
    const saved = await helper.commit([], false, { report, turnLabels });
    assert.deepEqual(saved.labels, expected);
    await helper.complete();
    const closing = await writer(project, "closing");
    await closing.commit([], true);
    await closing.complete();
    await db.recordStageFinal(context, closing.final, rules);
    assert.deepEqual((await db.readChangeSummary(context, closing.final.itemId, headRevision))?.labels, expected);
  });

test("a research report cannot claim a helper launch and keeps its checkpoint source", async (t) => {
  const project = await openProject(t);
  const run = await writer(project, "research", headRevision, "first", { baseRevision, research: "report" });
  const { itemId, traversalId, runId } = run.final;
  const result = {
    kind: "report" as const,
    projectId: project.projectId,
    itemId,
    traversalId,
    runId,
    sourceRevision: baseRevision,
    body: {
      findings: "One entry point",
      references: [{ path: "index.ts", line: 1 }],
      unverified: "Other callers",
      recommendations: "Keep it",
      followUps: "Check callers",
    },
  };
  const resultDigest = digest(result);
  await assert.rejects(run.commit([], false, { report: { digest: resultDigest, size: 1 } }), /helper launch/);
  const saved = await run.commit([], false, { research: { result, resultDigest } });
  assert.deepEqual(saved.labels, untrusted(run.checkpointId));
});

test("the final change carries the labels of completed helpers and a plan without a commit exactly once", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const planner = await writer(project, "planner");
  await planner.commit([(await planner.stage()).requestIdentity], false, { turnLabels: untrusted("plan") });
  await planner.complete();
  const helper = await writer(project, "helper", "c".repeat(40));
  await helper.commit([], true, { labels: { ...clean, sensitive: true, sSources: ["private"] } });
  await helper.complete();
  const report = await writer(project, "report");
  await report.commit([], false, { turnLabels: untrusted("report") });
  await report.complete();
  const late = await writer(project, "late", "d".repeat(40));
  await late.commit([], true, { labels: untrusted("late") });
  const closing = await writer(project, "closing");
  await closing.commit([], true, { labels: untrusted("writer") });
  await closing.complete();
  const { itemId } = closing.final;
  const read = () => db.readChangeSummary(ctx, itemId, headRevision);
  const before = await read();
  assert.ok(before);
  await assert.rejects(db.recordStageFinal(ctx, { ...closing.final, journalId: "wrong" }, rules), /invalid_request/);
  assert.deepEqual(await read(), before);
  const saved = await db.recordStageFinal(ctx, closing.final, rules);
  const after = await read();
  assert.deepEqual(after, {
    ...before,
    labels: { untrusted: true, uSources: ["plan", "report", "writer"], sensitive: true, sSources: ["private"] },
  });
  await late.complete();
  assert.deepEqual(await db.recordStageFinal(ctx, closing.final, rules), saved);
  assert.deepEqual(await read(), after);
});

// Why: the owner approves these labels. The function runs with the rights of its owner, so it can't rely on its callers.
test("the labels of a change stay as they are once its ticket left the pass or ended", async (t) => {
  const project = await openProject(t);
  const only = await writer(project, "only");
  await only.commit([], true);
  await only.complete();
  const { itemId, traversalId } = only.final;
  const raised = async (name: string) => {
    const labels = JSON.stringify(rules.joinLabels(untrusted("first"), untrusted(name)));
    const args = [itemId, headRevision, traversalId, Buffer.alloc(32), labels];
    const [row] = await project.asOwner("select public.raise_summary_labels($1,$2,$3,$4,$5) as raised", args);
    return row?.raised;
  };
  assert.equal(await raised("first"), true);
  await project.asOwner("update public.items_projection set status='delivered'");
  assert.equal(await raised("closed"), false);
  await project.asOwner(
    `update public.items_projection set status='running',route='[{"stageId":"review","traversalId":"next"}]'`,
  );
  assert.equal(await raised("left"), false);
  assert.deepEqual((await db.readChangeSummary(project.context, itemId, headRevision))?.labels, untrusted("first"));
});

test("a later traversal or a late checkpoint cannot relabel a stored change", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const first = await writer(project, "first");
  await first.commit([], true);
  await first.complete();
  const different = { labels: untrusted("later") };
  const late = await writer(project, "late");
  await db.recordStageFinal(ctx, first.final, rules);
  await assert.rejects(late.commit([], true, different), /IDEMPOTENCY_CONFLICT/);
  const prior = await writer(project, "prior", "c".repeat(40), "second");
  await prior.commit([], true);
  await prior.complete();
  const next = await writer(project, "next", "c".repeat(40), "next");
  await assert.rejects(next.commit([], true, different), /IDEMPOTENCY_CONFLICT/);
  await next.commit([], true);
  const shared = await writer(project, "shared", "c".repeat(40), "next");
  await assert.rejects(shared.commit([], true, different), /IDEMPOTENCY_CONFLICT/);
  assert.deepEqual((await db.readChangeSummary(ctx, first.final.itemId, headRevision))?.labels, clean);
  assert.deepEqual(
    await project.asOwner(
      "select has_any_column_privilege('factory_app','public.change_summaries','UPDATE') as writable",
    ),
    [{ writable: false }],
  );
});

test("one completed non-delegating run wins the pass even when two runs have the same head", async (t) => {
  const project = await openProject(t);
  const { context: ctx } = project;
  const planner = await writer(project, "planner");
  await planner.commit([(await planner.stage()).requestIdentity], true);
  await planner.complete();
  await assert.rejects(db.recordStageFinal(ctx, planner.final, rules), /invalid_request/);
  const a = await writer(project, "one");
  const b = await writer(project, "two");
  await a.commit([], true);
  await b.commit([], true);
  await assert.rejects(db.recordStageFinal(ctx, a.final, rules), /invalid_request/);
  await a.complete();
  await b.complete();
  await assert.rejects(
    db.recordStageFinal(ctx, { ...a.final, journalId: b.final.journalId }, rules),
    /invalid_request/,
  );
  const contenders = [a.final, b.final];
  const attempts = await Promise.allSettled(contenders.map((value) => db.recordStageFinal(ctx, value, rules)));
  const { itemId, traversalId } = a.final;
  const saved = await db.readTogether(ctx, (r) => r.stageFinal(itemId, traversalId));
  assert.ok(saved);
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  for (const value of contenders) {
    if (value.runId === saved.runId) {
      assert.deepEqual(saved, { runId: value.runId, headRevision, journalId: value.journalId });
      assert.deepEqual(await db.recordStageFinal(ctx, value, rules), saved);
    } else await assert.rejects(db.recordStageFinal(ctx, value, rules), /IDEMPOTENCY_CONFLICT/);
  }
  assert.equal(await db.readTogether(ctx, (r) => r.stageFinal(itemId, "other")), null);
});
