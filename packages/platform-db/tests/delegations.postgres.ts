import { afterEach, describe, expect, it } from "bun:test";
import type { Labels, RequestIdentity } from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import * as db from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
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

interface Change extends Pick<Parameters<typeof db.commitTurn>[2], "report" | "research" | "handoffs"> {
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
    {
      fail = false,
      labels = clean,
      turnLabels = clean,
      diff = "diff",
      exitCode,
      report,
      research,
      handoffs,
    }: Change = {},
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
        ...(handoffs && { handoffs }),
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

describe("delegations", () => {
  afterEach(closeLiveProjects);

  it("only the selected plan appears with the writer's checkpoint, without posting mail", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const { stage, commit, read, input, final } = await writer(project, "planner");
    const mail = await db.stageMessage(
      ctx,
      input,
      { tool: "pipeline_send", inputDigest: digest("mail"), proposalRef: "note", admissionRef: "yes" },
      rules,
    );
    const staged = await stage();
    expect(staged.requestIdentity).not.toStrictEqual(mail.requestIdentity);
    expect(staged.inputDigest).toBe(digest(plan));
    expect(await stage()).toStrictEqual(staged);
    await expect(stage({ ...plan, parts: plan.parts.slice(1) })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const selected = [staged.requestIdentity];
    expect(await read()).toBe(null);
    await expect(commit(selected, true, { fail: true })).rejects.toThrow(/invalid/i);
    expect(await read()).toBe(null);
    const saved = await commit(selected, true);
    expect(saved.postedMessageIds).toStrictEqual([]);
    expect(await commit(selected, true)).toStrictEqual(saved);
    await expect(commit([], true)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const published = await read();
    if (!published) expect.unreachable();
    expect(published.identity).toStrictEqual(staged.requestIdentity);
    expect(published.plan).toStrictEqual(plan);
    expect(published.head).toStrictEqual({ headRevision, journalId: final.journalId });
    await expect(stage()).rejects.toThrow(/attempt_superseded/);
    const { logicalTurn, publicationSlot } = staged.requestIdentity;
    const direct = (scope: LiveProject) =>
      scope.asOwner("select public.published_delegation($1,$2,$3) as plan", [
        logicalTurn.assignmentId,
        logicalTurn.logicalTurnSeq,
        publicationSlot,
      ]);
    expect(await direct(project)).toStrictEqual([{ plan }]);
    expect(await direct(await openProject())).toStrictEqual([{ plan: null }]);
    // Forced row security alone would pass the foreign read even if the routine lost its own scope check.
    const [routine] = await project.asOwner(
      "select prosrc from pg_proc where oid='public.published_delegation(text,bigint,bigint)'::regprocedure",
    );
    expect(String(routine?.prosrc)).toMatch(/p\.project_id\s*=\s*current_setting\('app\.project_id'\)::uuid/);
    const omitted = await writer(project, "omitted");
    await omitted.stage();
    await omitted.commit([]);
    expect(await omitted.read()).toBe(null);
  });

  it("an owner remark turns the selected request into an abandoned slot", async () => {
    const project = await openProject();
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
    if (outcome.restart !== true) expect.unreachable();
    expect(await read()).toBe(null);
    expect(await project.asOwner("select request->>'state' as state from public.staged_messages")).toStrictEqual([
      { state: "abandoned" },
    ]);
  });

  it("a pause accepts finished work on the same traversal but refuses a new session", async () => {
    const project = await openProject();
    const { context: ctx, asOwner } = project;
    const planner = await writer(project, "planner");
    const staged = await planner.stage();
    await asOwner("update public.items_projection set status='paused'");
    await planner.commit([staged.requestIdentity]);
    await planner.complete();
    const request = await planner.read();
    if (!request) expect.unreachable();
    expect(await db.recordDelegationDecision(ctx, request, accepted)).toStrictEqual(accepted);
    await expect(writer(project, "early")).rejects.toMatchObject({ code: "stale_revision", final: true });
    await asOwner("update public.items_projection set status='running'");
    const helper = await writer(project, "helper");
    await asOwner("update public.items_projection set status='paused'");
    await helper.commit([], true);
    await helper.complete();
    await db.recordDelegationEnd(ctx, request, 0, { outcome: "done", reportRef: "report" });
    if ((await planner.read())?.ends.length !== 1) expect.unreachable();
  });

  it("a writer that finishes a plan after its traversal ends gets a final stale refusal", async () => {
    const project = await openProject();
    const { stage, commit, read } = await writer(project, "late");
    const staged = await stage();
    await project.asOwner('update public.items_projection set route=\'[{"stageId":"build","traversalId":"next"}]\'');
    await expect(commit([staged.requestIdentity])).rejects.toMatchObject({ code: "stale_revision", final: true });
    expect(await read()).toBe(null);
  });

  it("decision retries keep the first answer and parts finish once in plan order", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const { stage, commit, complete, read } = await writer(project, "plan");
    await commit([(await stage()).requestIdentity]);
    const request = await read();
    if (!request) expect.unreachable();
    expect(request.head).toStrictEqual({ headRevision: baseRevision });
    await expect(db.recordDelegationDecision(ctx, request, accepted)).rejects.toThrow(/stale_revision/);
    await complete();
    await expect(
      db.recordDelegationDecision(ctx, { ...request, inputDigest: digest("different") }, accepted),
    ).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect(await db.recordDelegationDecision(ctx, request, accepted)).toStrictEqual(accepted);
    expect(await db.recordDelegationDecision(ctx, request, refused)).toStrictEqual(accepted);
    const end = { outcome: "done", reportRef: "report" } as const;
    const failed = { outcome: "out_of_scope" } as const;
    await expect(db.recordDelegationEnd(ctx, request, 1, failed)).rejects.toThrow(/invalid_request/);
    await db.recordDelegationEnd(ctx, request, 0, end);
    await db.recordDelegationEnd(ctx, request, 1, failed);
    await db.recordDelegationEnd(ctx, request, 0, end);
    await expect(db.recordDelegationEnd(ctx, request, 0, failed)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(db.recordDelegationEnd(ctx, request, 2, end)).rejects.toThrow(/invalid_request/);
    expect((await read())?.ends).toStrictEqual([end, failed]);
    const next = await writer(project, "next");
    await next.commit([(await next.stage()).requestIdentity]);
    await next.complete();
    const second = await next.read();
    if (!second) expect.unreachable();
    expect(await db.recordDelegationDecision(ctx, second, refused)).toStrictEqual(refused);
    expect(await db.recordDelegationDecision(ctx, second, accepted)).toStrictEqual(refused);
    await expect(db.recordDelegationEnd(ctx, second, 0, end)).rejects.toThrow(/invalid_request/);
  });

  it("a closing writer can keep the helper's head with joined labels and exact turn replays", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const helper = await writer(project, "helper");
    const first = { labels: untrusted("helper"), exitCode: 0 };
    const original = await helper.commit([], true, first);
    const closing = await writer(project, "closing");
    // The same command can end differently in another sandbox. That must not cost the finished work.
    const last = { labels: { ...untrusted("writer"), sensitive: true, sSources: ["report"] }, exitCode: 1 };
    await expect(closing.commit([], true, { ...last, diff: "changed" })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const saved = await closing.commit([], true, last);
    const { itemId, runId, journalId } = closing.final;
    const labels = rules.joinLabels(first.labels, last.labels);
    expect(
      await project.asOwner("select public.raise_summary_labels($1,$2,$3,$4,$5) as raised", [
        itemId,
        headRevision,
        closing.final.traversalId,
        Buffer.alloc(32),
        JSON.stringify(last.labels),
      ]),
    ).toStrictEqual([{ raised: false }]);
    const stored = await db.readChangeSummary(ctx, itemId, headRevision);
    expect([stored?.labels, stored?.checks?.[0]?.end]).toStrictEqual([labels, { variant: "exited", exitCode: 0 }]);
    expect(await helper.commit([], true, first)).toStrictEqual(original);
    await helper.complete();
    expect(await closing.commit([], true, last)).toStrictEqual(saved);
    await expect(closing.commit([], true, { labels })).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await expect(closing.commit([])).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await closing.complete();
    await project.asOwner("update public.items_projection set status='paused'");
    expect(await db.recordStageFinal(ctx, closing.final, rules)).toStrictEqual({ runId, headRevision, journalId });
  });

  // A report-only helper reaches the gate through the completed checkpoint even without a change summary.
  for (const exposed of [false, true])
    it(`the closing change inherits ${exposed ? "both helper inputs" : "no source from a clean helper"}`, async () => {
      const project = await openProject();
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
      expect(saved.labels).toStrictEqual(expected);
      await helper.complete();
      const closing = await writer(project, "closing");
      await closing.commit([], true);
      await closing.complete();
      await db.recordStageFinal(context, closing.final, rules);
      expect((await db.readChangeSummary(context, closing.final.itemId, headRevision))?.labels).toStrictEqual(expected);
    });

  it("a research report cannot claim a helper launch and keeps its checkpoint source", async () => {
    const project = await openProject();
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
    await expect(run.commit([], false, { report: { digest: resultDigest, size: 1 } })).rejects.toThrow(/helper launch/);
    const saved = await run.commit([], false, { research: { result, resultDigest } });
    expect(saved.labels).toStrictEqual(untrusted(run.checkpointId));
  });

  it("the final change carries the labels of completed helpers and a plan without a commit exactly once", async () => {
    const project = await openProject();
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
    if (!before) expect.unreachable();
    await expect(db.recordStageFinal(ctx, { ...closing.final, journalId: "wrong" }, rules)).rejects.toThrow(
      /invalid_request/,
    );
    expect(await read()).toStrictEqual(before);
    const saved = await db.recordStageFinal(ctx, closing.final, rules);
    const after = await read();
    expect(after).toStrictEqual({
      ...before,
      labels: { untrusted: true, uSources: ["plan", "report", "writer"], sensitive: true, sSources: ["private"] },
    });
    await late.complete();
    expect(await db.recordStageFinal(ctx, closing.final, rules)).toStrictEqual(saved);
    expect(await read()).toStrictEqual(after);
  });

  // Why: the owner approves these labels. The function runs with the rights of its owner, so it can't rely on its callers.
  it("the labels of a change stay as they are once its ticket left the pass or ended", async () => {
    const project = await openProject();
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
    expect(await raised("first")).toBe(true);
    await project.asOwner("update public.items_projection set status='delivered'");
    expect(await raised("closed")).toBe(false);
    await project.asOwner(
      `update public.items_projection set status='running',route='[{"stageId":"review","traversalId":"next"}]'`,
    );
    expect(await raised("left")).toBe(false);
    expect((await db.readChangeSummary(project.context, itemId, headRevision))?.labels).toStrictEqual(
      untrusted("first"),
    );
  });

  it("a returned writer checkpoints the same change with its own turn labels", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const first = await writer(project, "first");
    await first.commit([], true, { exitCode: 0 });
    await first.complete();
    const { itemId, journalId } = first.final;
    const original = await db.readChangeSummary(ctx, itemId, headRevision);
    expect(original?.checks?.[0]?.end).toEqual({ variant: "exited", exitCode: 0 });

    const returned = await writer(project, "returned", headRevision, "returned", {
      writing: baseRevision,
      startingChange: { headRevision, journalId },
    });
    const labels = untrusted("review-and-decision");
    const result = {
      labels,
      turnLabels: labels,
      handoffs: {
        programStart: "returned-start",
        questions: [],
        handoff: {
          typeOfWork: "repair",
          result: "done",
          smooth: "yes",
          decisions: [{ what: "Keep the commit unchanged", why: "The owner deferred the missing export." }],
        },
      },
    } satisfies Change;
    await expect(returned.commit([], true, { ...result, diff: "different patch" })).rejects.toThrow(
      /IDEMPOTENCY_CONFLICT/,
    );
    const saved = await returned.commit([], true, result);
    expect(saved.labels).toEqual(labels);
    expect(await returned.commit([], true, result)).toEqual(saved);
    expect(await db.readChangeSummary(ctx, itemId, headRevision)).toEqual(original);
    await returned.complete();
    expect(await db.readTogether(ctx, (read) => read.runResult(returned.final.runId))).toBe(returned.final.journalId);
    expect(await db.readTogether(ctx, (read) => read.traversalRuns(itemId, returned.final.traversalId))).toMatchObject([
      { runId: returned.final.runId, headRevision, phase: "completed" },
    ]);
  });

  it("a later traversal or a late checkpoint cannot relabel a stored change", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const first = await writer(project, "first");
    await first.commit([], true);
    await first.complete();
    const different = { labels: untrusted("later") };
    const late = await writer(project, "late");
    await db.recordStageFinal(ctx, first.final, rules);
    await expect(late.commit([], true, different)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    const prior = await writer(project, "prior", "c".repeat(40), "second");
    await prior.commit([], true);
    await prior.complete();
    const next = await writer(project, "next", "c".repeat(40), "next");
    await expect(next.commit([], true, different)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    await next.commit([], true);
    const shared = await writer(project, "shared", "c".repeat(40), "next");
    await expect(shared.commit([], true, different)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    expect((await db.readChangeSummary(ctx, first.final.itemId, headRevision))?.labels).toStrictEqual(clean);
    expect(
      await project.asOwner(
        "select has_any_column_privilege('factory_app','public.change_summaries','UPDATE') as writable",
      ),
    ).toStrictEqual([{ writable: false }]);
  });

  it("one completed non-delegating run wins the pass even when two runs have the same head", async () => {
    const project = await openProject();
    const { context: ctx } = project;
    const planner = await writer(project, "planner");
    await planner.commit([(await planner.stage()).requestIdentity], true);
    await planner.complete();
    await expect(db.recordStageFinal(ctx, planner.final, rules)).rejects.toThrow(/invalid_request/);
    const a = await writer(project, "one");
    const b = await writer(project, "two");
    await a.commit([], true);
    await b.commit([], true);
    await expect(db.recordStageFinal(ctx, a.final, rules)).rejects.toThrow(/invalid_request/);
    await a.complete();
    await b.complete();
    await expect(db.recordStageFinal(ctx, { ...a.final, journalId: b.final.journalId }, rules)).rejects.toThrow(
      /invalid_request/,
    );
    const contenders = [a.final, b.final];
    const attempts = await Promise.allSettled(contenders.map((value) => db.recordStageFinal(ctx, value, rules)));
    const { itemId, traversalId } = a.final;
    const saved = await db.readTogether(ctx, (r) => r.stageFinal(itemId, traversalId));
    if (!saved) expect.unreachable();
    if (attempts.filter((a) => a.status === "fulfilled").length !== 1) expect.unreachable();
    for (const value of contenders) {
      if (value.runId === saved.runId) {
        expect(saved).toStrictEqual({ runId: value.runId, headRevision, journalId: value.journalId });
        expect(await db.recordStageFinal(ctx, value, rules)).toStrictEqual(saved);
      } else await expect(db.recordStageFinal(ctx, value, rules)).rejects.toThrow(/IDEMPOTENCY_CONFLICT/);
    }
    expect(await db.readTogether(ctx, (r) => r.stageFinal(itemId, "other"))).toBe(null);
  });
});
