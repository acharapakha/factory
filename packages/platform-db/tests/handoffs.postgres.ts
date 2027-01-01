import { afterEach, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import type { Handoff, HandoffSearch, TurnHandoffs } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import * as db from "@acharapakha/factory-platform-db";
import {
  clean,
  closeLiveProjects,
  type LiveProject,
  openOwner,
  openProject,
  startRun,
} from "@acharapakha/factory-platform-db/live-run";
import { aTurnCommit, testChannelRules as rules, testRunRules } from "@acharapakha/factory-testkit";

const baseRevision = "a".repeat(40);
const headRevision = "b".repeat(40);
const said: Handoff = {
  typeOfWork: "implementation",
  result: "partly_done",
  smooth: "with_detours",
  decisions: [{ what: 'Kept the "old" Parser', why: "Two callers need it" }],
  open: ["The docs"],
};
const sealed = (handoff?: Handoff): TurnHandoffs => ({
  programStart: "start-1",
  ...(handoff && { handoff }),
  questions: [{ programStart: "start-2", typeOfWork: "question", result: "done", durationMs: 12 }],
});

async function begin(project: LiveProject, name: string, launch: Parameters<typeof startRun>[2] = {}) {
  const { context: ctx } = project;
  const started = await startRun(project, name, { item: "one", writing: baseRevision, ...launch });
  const { logicalTurn, fence, runId } = started;
  const input = { logicalTurn, fence };
  const commit = async (handoffs?: TurnHandoffs, labels = clean) => {
    const batchId = `batch-${name}`;
    const presented = { logicalTurn, batchId, objectiveRef: "objective", possiblySeen: false, refused: [] };
    await db.bindBatch(ctx, input, { ...presented, variant: "objective_only" }, rules, digest("objective"));
    const journalRef = `journal-${digest(name).slice(7)}`;
    const command = aTurnCommit({ ...input, batchId, checkpointId: `checkpoint-${name}`, journalRef });
    await db.commitTurn(
      ctx,
      command,
      {
        labels,
        resultRef: journalRef,
        ...(handoffs && { handoffs }),
        completion: {
          ...input,
          variant: "completed",
          journalRef,
          journalDigest: digest(name),
          usageRef: "usage",
          consumedDeliveryIds: [],
          stagedRequests: [],
          turnOutcome: "result",
          failureObservations: [],
          stopReason: "end",
          wipCommit: headRevision,
        },
        summary: {
          repository: "repo",
          baseRevision,
          headRevision,
          truncated: false,
          files: [{ path: "src/a.ts", status: "modified", additions: 1, deletions: 0, binary: false }],
          diffRef: "diff",
          diffDigest: digest("diff"),
          commitCount: 1,
          labels: clean,
          checks: [{ command: "test", end: { variant: "exited", exitCode: 0 } }],
        },
      },
      rules,
    );
  };
  const stop = () =>
    db.fenceAttempt(
      ctx,
      { projectId: ctx.projectId, runId, requestId: randomUUID(), variant: "stop" } as Parameters<
        typeof db.fenceAttempt
      >[1],
      testRunRules,
    );
  return { ...started, commit, stop };
}

const find = async (project: LiveProject, search: HandoffSearch = {}) => {
  const { context } = await openOwner(project);
  const found = await db.readTogether(context, (read) => read.handoffs(search));
  return (found?.rows ?? []).map(({ record }) => record);
};
const remove = async (project: LiveProject, itemId: string, handoffId: string) => {
  const { context } = await openOwner(project);
  return db.removeHandoff(context, {
    commandId: randomUUID(),
    operationName: "RemoveHandoff",
    target: itemId,
    preconditions: {},
    payload: { handoffId },
    originalSchemaId: "urn:factory:session:RemoveHandoff:1",
    causation: { variant: "root", correlationId: "remove" },
    servingBuild: "test",
  } as Parameters<typeof db.removeHandoff>[1]);
};

describe("handoffs", () => {
  afterEach(closeLiveProjects);

  it("the agent's handoff is saved with its result and the end of the run adds nothing", async () => {
    const project = await openProject();
    const { commit, stop, runId, fence, itemId } = await begin(project, "writer");
    await commit(sealed(said));
    await stop();
    const rows = await find(project);
    expect(rows).toHaveLength(2);
    expect(rows.find(({ role }) => role === "writer")).toMatchObject({
      format: 1,
      itemId,
      runId,
      attemptId: fence.attemptId,
      programStart: "start-1",
      author: "agent",
      typeOfWork: "implementation",
      result: "partly_done",
      smooth: "with_detours",
      revision: headRevision,
      claims: said,
    });
    expect(rows.find(({ role }) => role === "question")).toMatchObject({
      runId,
      programStart: "start-2",
      author: "factory",
      result: "done",
      smooth: "unknown",
      attemptId: fence.attemptId,
    });
    const { context } = await openOwner(project);
    const found = await db.readTogether(context, (read) => read.handoffs({ role: "writer" }));
    expect(found?.rows[0]?.summary?.checks).toHaveLength(1);
  });

  it("the factory writes the handoff of a run that ends without one, and the real end replaces a first guess", async () => {
    const project = await openProject();
    const stopped = await begin(project, "stopped");
    await stopped.stop();
    const [first] = await find(project);
    expect(first).toMatchObject({
      runId: stopped.runId,
      author: "factory",
      role: "writer",
      typeOfWork: "implementation",
      result: "interrupted",
      smooth: "unknown",
      attemptId: stopped.fence.attemptId,
    });
    expect(first).not.toHaveProperty("claims");
    const [fence] = await project.asOwner("select generation,revision from public.run_fences where run_id=$1", [
      stopped.runId,
    ]);
    const held = { generation: Number(fence?.generation), revision: Number(fence?.revision) };
    const lost = { itemId: stopped.itemId, runId: stopped.runId, ...held };
    expect(await db.releaseLostAgent(project.context, lost)).toBe(true);
    const rows = await find(project);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ result: "failed", replaces: first?.handoffId });
  });

  it("a result without a handoff gets the factory's in the same step, with the start of its program", async () => {
    const project = await openProject();
    const { commit, stop, fence } = await begin(project, "silent");
    await commit(sealed());
    const expected = {
      author: "factory",
      result: "done",
      revision: headRevision,
      programStart: "start-1",
      attemptId: fence.attemptId,
    };
    expect(await find(project, { role: "writer" })).toMatchObject([expected]);
    await stop();
    expect(await find(project, { role: "writer" })).toMatchObject([expected]);
  });

  it("a short question keeps its record when its run is stopped, and it is removed on its own", async () => {
    const project = await openProject();
    const { stop, itemId, logicalTurn, fence } = await begin(project, "asked");
    const keep = (question: Partial<TurnHandoffs["questions"][number]>, running = false) =>
      db.saveQuestion(
        project.context,
        { logicalTurn, fence },
        { programStart: "start-3", typeOfWork: "decision", result: "interrupted", durationMs: 5, ...question },
        running,
        testRunRules,
      );
    await keep({}, true);
    // Nothing claims an end while the agent can still answer.
    expect(await find(project)).toHaveLength(0);
    await stop();
    const revision = "c".repeat(40);
    const question = { name: "round_design", outcome: "answered" } as const;
    await keep({ result: "done", handoff: said, revision, question });
    await keep({ result: "failed", question: { name: "round_design", outcome: "timeout" } });
    const [kept, ...others] = await find(project, { role: "question" });
    expect(others).toHaveLength(0);
    expect(kept).toMatchObject({ author: "agent", programStart: "start-3", claims: said, revision });
    if (!kept) expect.unreachable();
    const shown = () => db.readHandoffs(project.context, [kept.handoffId]);
    expect(await shown()).toMatchObject([{ measured: { durationMs: 5, question } }]);
    expect((await remove(project, itemId, kept.handoffId)).disposition).toBe("applied");
    expect(await shown()).toHaveLength(0);
    await expect(
      db.saveQuestion(
        project.context,
        { logicalTurn, fence: { ...fence, generation: 9 } },
        { programStart: "start-4", typeOfWork: "decision", result: "done", durationMs: 5 },
        false,
        testRunRules,
      ),
    ).rejects.toThrow();
  });

  it("a research run's handoff names the commit that it read", async () => {
    const project = await openProject();
    const { stop } = await begin(project, "plan", { research: "brief", baseRevision });
    await stop();
    expect(await find(project)).toMatchObject([{ role: "researcher", revision: baseRevision }]);
  });

  it("work that goes on with a returned change gets the handoffs of the item before", async () => {
    const project = await openProject();
    const { commit, itemId } = await begin(project, "before");
    await commit(sealed(said));
    const passed = async (name: string) => {
      const { logicalTurn, fence } = await begin(project, name, { item: name });
      const sources = await db.readTurnSources(project.context, { logicalTurn, fence });
      return sources.bound ? expect.unreachable() : sources.handoffs;
    };
    expect(await passed("other")).toHaveLength(0);
    // Stands in for the owner's commands. Their receipt is any stored one.
    await remove(project, itemId, "none");
    const from = "from public.command_receipts limit 1";
    await project.asOwner(`insert into public.item_takeovers select project_id,$1,command_key,now() ${from}`, [itemId]);
    await project.asOwner(
      `insert into public.takeover_resolutions select project_id,$1,'item-next',command_key,now() ${from}`,
      [itemId],
    );
    expect(await passed("next")).toMatchObject([{ brief: false }]);
  });

  it("words and fields find a handoff, field names do not, and a removed one is gone for everybody", async () => {
    const project = await openProject();
    const { commit, stop, itemId } = await begin(project, "found");
    await commit(sealed(said));
    await stop();
    expect(await find(project, { itemId, words: '"OLD" parser  callers' })).toHaveLength(1);
    expect(await find(project, { words: "decisions" })).toHaveLength(0);
    expect(await find(project, { words: "parser", result: "done" })).toHaveLength(0);
    const [written] = await find(project, {
      typeOfWork: "implementation",
      result: "partly_done",
      smooth: "with_detours",
    });
    if (!written) expect.unreachable();
    expect((await remove(project, "another", written.handoffId)).disposition).toBe("declined");
    expect((await remove(project, itemId, written.handoffId)).disposition).toBe("applied");
    expect((await find(project)).map(({ role }) => role)).toStrictEqual(["question"]);
    expect(await project.asOwner("select claims from public.handoffs where author='agent'")).toStrictEqual([
      { claims: null },
    ]);
    // Nothing takes its place, also when the run ends once more.
    await stop().catch(() => {});
    expect(await find(project, { words: "parser" })).toHaveLength(0);
  });

  it("text of an agent that had read something sensitive is not found by its words", async () => {
    const project = await openProject();
    const { commit } = await begin(project, "private");
    await commit(sealed(said), { ...clean, sensitive: true, sSources: ["secret"] });
    expect(await find(project, { words: "parser" })).toHaveLength(0);
    expect(await find(project, { role: "writer" })).toHaveLength(1);
  });

  it("pages follow each other without a gap", async () => {
    const project = await openProject();
    const { commit } = await begin(project, "pages");
    await commit(sealed(said));
    const [newest] = await find(project, { limit: 1 });
    if (!newest) expect.unreachable();
    const next = await find(project, { limit: 1, cursor: newest.handoffId });
    expect(next).toHaveLength(1);
    expect(next[0]?.handoffId).not.toBe(newest.handoffId);
  });
});
