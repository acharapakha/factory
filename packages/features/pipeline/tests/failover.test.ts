import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { RunId } from "@acharapakha/factory-contracts/kernel";
import { approve, codeHost } from "./code-host.ts";
import { AT, DIGEST, type Item, Lab, PROJECT, resolved, shippedType, stage, task } from "./harness.ts";

const bound = (role: string, id = "build") => stage({ taskId: task(id).taskId, roleMode: "default", role });
const build = { stagePlans: { build: bound("lead") } };

async function running(item: Item) {
  const { runs } = await item.until("a run", (s) => s.heldTurnSlots === 1);
  const [id] = Object.keys(runs) as RunId[];
  assert.ok(id);
  return id;
}

describe("replacing a run within its role binding", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.legacy();
  });
  after(() => lab.env.teardown());

  // A result can arrive while a pause or a stop holds up the next start. A late request cannot start one more.
  for (const [variant, resume] of [
    ["pause", "item"],
    ["stop", "item"],
    ["stop", "run"],
  ] as const)
    test(`a ${variant} holds the replacement until the ${resume} is resumed`, async () => {
      await lab.item(build, {}, async (item) => {
        const runId = await running(item);
        const target = variant === "pause" ? {} : { runId };
        await item.command({ variant, ...target });
        await item.finishRun("build");
        const held = await item.until(
          "the item paused without a run",
          (s) => s.item.tag === "paused" && !Object.keys(s.runs).length,
        );
        assert.partialDeepStrictEqual(item.inputs("pipeline.recordTransition.v1").at(-1), {
          fromState: "running",
          toState: "paused",
        });
        assert.equal(held.heldTurnSlots, 0);
        assert.equal((await item.runStarts()).length, 1);
        const request = { projectId: PROJECT, assignmentId: "build", runId, commandKey: crypto.randomUUID() };
        await item.signal("pipeline.successorRequested.v1", request);
        await item.signal("pipeline.successorRequested.v1", request);
        const beforeResume = item.inputs("pipeline.recordTransition.v1").length;
        await item.command({
          variant: "resume",
          ...(resume === "run" && { runId }),
          expectedRevision: String(held.revision),
        });
        assert.partialDeepStrictEqual(item.inputs("pipeline.recordTransition.v1")[beforeResume], {
          fromState: "paused",
          toState: "running",
        });
        assert.equal((await item.result()).item.tag, "closed");
        const starts = await item.runStarts();
        assert.equal(starts.length, 2);
        const [first, next] = starts;
        assert.ok(first && next);
        assert.equal(first.role, "lead");
        assert.notEqual(next.runId, runId);
        assert.deepEqual(next, { ...first, runId: next.runId, predecessor: { runId, reason: "failover" } });
        assert.partialDeepStrictEqual(item.inputs("lease.release.v1"), [
          { runId, reason: "run_enters_wait" },
          { runId: next.runId, reason: "run_ended" },
        ]);
      });
    });

  test("resuming the item leaves a separate stop on an open run alone", async () => {
    const plan = stage(...build.stagePlans.build.tasks, task("other", "held"));
    await lab.item({ stagePlans: { build: plan } }, {}, async (item) => {
      const { runs } = await item.until("both runs", (s) => s.heldTurnSlots === 2);
      const ids = Object.keys(runs) as RunId[];
      for (const runId of ids) await item.command({ variant: "stop", runId });
      assert.equal((await item.state()).item.tag, "running");
      await item.finishRun("build");
      await item.until("held replacement", (s) => s.item.tag === "paused");
      await item.command({ variant: "resume" });
      const other = ids.find((id) => runs[id] === "other");
      assert.ok(other);
      assert.deepEqual((await item.state()).stoppedRuns, [other]);
      await item.command({ variant: "resume", runId: other });
      await item.finishRun("other");
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  // Even a child already closing with a normal outcome must not undo the owner's cancellation.
  test("a cancel of one run wins over its failover", async () => {
    await lab.item(build, {}, async (item) => {
      await item.command({ variant: "cancel", runId: await running(item) });
      assert.partialDeepStrictEqual((await item.result()).item, {
        tag: "failed",
        reasonRef: "task_failed_after_retries",
      });
      assert.equal((await item.runStarts()).length, 1);
    });
  });

  test("a cancel of the stopped assignment also counts after the child has closed", async () => {
    await lab.item(build, {}, async (item) => {
      const runId = await running(item);
      await item.command({ variant: "stop", runId });
      await item.finishRun("build");
      await item.until("waiting for resume", (s) => !Object.keys(s.runs).length);
      await item.command({ variant: "cancel", runId });
      assert.partialDeepStrictEqual((await item.result()).item, {
        tag: "failed",
        reasonRef: "task_failed_after_retries",
      });
      assert.equal((await item.runStarts()).length, 1);
    });
  });

  test("a revocation replaces the runtime but does not lift a stop", async () => {
    let count = 0;
    const runtime = async () => resolved(`rt-${++count}`, count);
    await lab.item(build, { "releases.resolveRuntime.v1": runtime }, async (item) => {
      const runId = await running(item);
      await item.command({ variant: "stop", runId });
      await item.finishRun("build");
      await item.until("waiting for resume", (s) => !Object.keys(s.runs).length);
      await item.signal("pipeline.runtimeRevoked.v1", {
        revocationId: "revo-1",
        componentDigest: DIGEST,
        scope: { projectId: PROJECT },
        effectiveAt: AT,
        affectedManifestRefs: ["rt-1"],
      });
      await item.until("revocation", (s) => s.stage?.tag === "resolving_runtime" && s.item.tag === "paused");
      assert.equal((await item.runStarts()).length, 1);
      await item.command({ variant: "resume", runId });
      assert.equal((await item.result()).item.tag, "closed");
      assert.partialDeepStrictEqual(await item.runStarts(), [
        { runId },
        { predecessor: { runId, reason: "revoke" }, stageRuntime: { runtimeManifestRef: "rt-2" } },
      ]);
    });
  });

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const reviewed = (role: string) => ({
    workDefinition: entry.definition,
    stagePlans: { ...stagePlans, review: { ...bound(role, "review-1"), timeLimitMs: 30 * 60_000 } },
  });

  test("ten replacements cover all tasks, even across continue-as-new", async () => {
    const plan = { stagePlans: { build: bound("moves"), check: bound("keeps_moving", "check") }, historySoftLimit: 1 };
    await lab.item(plan, {}, async (item) => {
      await item.called("lease.release.v1", 3);
      // A broken limit must fail the test even if the run would keep switching forever.
      await item.until("the limit", (s) => s.item.tag === "failed" || item.inputs("lease.release.v1").length > 12);
      assert.equal(item.inputs("lease.release.v1").length, 12);
      const end = await item.result();
      assert.equal(end.continuedRuns, 1);
      assert.partialDeepStrictEqual(end.item, { tag: "failed", reasonRef: "run_needs_another_provider" });
    });
  });

  test("a review that exhausts the replacements fails and leads on to shipping", async () => {
    await lab.item(reviewed("keeps_moving"), {}, async (item) => {
      await item.until("shipping", (s) => s.approval !== null || item.inputs("lease.release.v1").length > 12);
      assert.equal((await item.runStarts()).length, 12);
      await approve(item, "appr-1");
      assert.equal((await item.result()).edgeCounters.review_failed, 1);
    });
  });

  // An unsafe review must not be skipped on the way to an approval.
  for (const role of ["unproven_moves", "other", "claimed"])
    test(`no new run or approval for a supersession reported as ${role}`, async () => {
      await lab.item(reviewed(role), {}, async (item) => {
        const end = await item.until("failure or approval", (s) => s.item.tag === "failed" || s.approval !== null);
        assert.partialDeepStrictEqual(end.item, { tag: "failed", reasonRef: "run_end_unproven" });
        assert.equal((await item.runStarts()).length, 2);
        assert.deepEqual(item.inputs("approval.request.v1"), []);
      });
    });

  test("the replacement has only the time left in this review", async () => {
    await lab.item(reviewed("validator"), {}, async (item) => {
      const { runs } = await item.until("review", (s) => Object.values(s.runs).includes(task("review-1").taskId));
      await item.sleep("29 minutes");
      await item.finishRun("review-1");
      await item.until("replacement", (s) => Object.keys(s.runs).some((id) => !Object.hasOwn(runs, id)));
      const next = (await item.runStarts())[2];
      assert.ok(next);
      await item.sleep("1 minute");
      await item.sleep("2 seconds");
      assert.partialDeepStrictEqual(await item.sent(), [
        { to: `run/${next.runId}`, payload: { kind: "cancel", causeRef: "stage_time_over" } },
      ]);
      await approve(item, "appr-1");
      assert.equal((await item.result()).edgeCounters.review_failed, 1);
    });
  });

  // The replacement stays in the same pass, including after a failed check sent the change back.
  test("each pass gets its own review and approval, and failover spends no return or join", async () => {
    const { host, fakes } = codeHost(["red", "green"]);
    const plan = {
      workDefinition: entry.definition,
      stagePlans: { ...stagePlans, implement: bound("moves", "implement-1") },
    };
    await lab.item(
      plan,
      {
        ...fakes,
        "gate.returnCi.v1": async () => {
          host.head++;
          return { variant: "returned", ref: "finding-1", number: 1 };
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        const held = await item.until("approval for the correction", (s) => s.approval?.approvalId === "appr-1-next");
        // Only the look at the target branch before the correction is planned.
        assert.equal(held.joins, 1);
        assert.equal(held.replacements, 2);
        assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr"]);
        await approve(item, "appr-1-next");
        const end = await item.result();
        assert.equal(end.item.tag, "closed");
        assert.deepEqual(end.edgeCounters, { impl_passed: 2, review_passed: 2, ship_sent_back: 1, ship_passed: 1 });
        const starts = await item.runStarts();
        assert.deepEqual(
          starts.map((s) => s.predecessor?.runId),
          [undefined, starts[0]?.runId, undefined, undefined, starts[3]?.runId, undefined],
        );
      },
    );
  });
});
