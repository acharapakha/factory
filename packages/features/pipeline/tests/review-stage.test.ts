// A stage whose agent only reads the finished change, between the work and its shipping.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { ApplicationFailure } from "@temporalio/workflow";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { AT, DIGEST, type Item, Lab, PROJECT, RELEASED, resolved, shippedType, stage, task } from "./harness.ts";

const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";
const reviewRuns = (state: WorkItemSnapshot) =>
  state.stage?.traversal.stageId === "review" && state.heldTurnSlots === 1;

// Why: the change is finished when its review begins, so no end of that review may lose it. Only a protected value
// still ends the item, because the owner has to find out how the agent got it.
describe("the shipped type with a review", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.legacy();
  });
  afterEach(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const reviewed = (profile: string, plan = {}) => ({
    stagePlans: { ...stagePlans, review: { ...stage(task("review-1", profile)), ...plan } },
    workDefinition: entry.definition,
  });
  const delivers = async (item: Item) => {
    await item.until("approval pending", approvalPending);
    await item.resolveApproval("approved");
    if ((await item.result()).item.tag !== "closed") expect.unreachable();
    if ((await item.runStarts()).length !== 2) expect.unreachable();
  };

  for (const profile of ["default", "gives_up", "moves", "puzzles", "misfits", "quota_reset_too_far"])
    it(`a review that ends as "${profile}" leads to the owner`, async () => {
      await lab.item(reviewed(profile), {}, delivers);
    });

  // Why: with only one of the two answers, nobody has looked at the whole change.
  it("two reviewers work at the same time, and the owner is asked if one gives up", async () => {
    const big: Fakes = { "releases.resolveRuntime.v1": async () => ({ ...resolved("rt-1"), bigChange: true }) };
    await lab.item(reviewed("held"), big, async (item) => {
      const { runs } = await item.until(
        "both reviews run",
        ({ stage, heldTurnSlots }) => stage?.traversal.stageId === "review" && heldTurnSlots === 2,
      );
      expect<unknown>(Object.values(runs).sort()).toStrictEqual(["review-1", "review-1-design"]);
      const [runId = ""] = Object.keys(runs);
      await item.signal("pipeline.successorRequested.v1", {
        projectId: PROJECT,
        assignmentId: "review-1",
        runId,
        commandKey: crypto.randomUUID(),
      });
      await item.until("approval pending", approvalPending);
      if ((await item.state()).edgeCounters.review_failed !== 1) expect.unreachable();
      await item.resolveApproval("approved");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  for (const kind of ["mechanical", "item"] as const) {
    it(`starts only the reviewers needed on return (${kind})`, async () => {
      const planOfReview = {
        kind,
        headRevision: "a".repeat(40),
        diffDigest: DIGEST,
        previous: "before",
        priorDigest: DIGEST,
        ...(kind === "item" && { only: "design" as const }),
      };
      const calls: Fakes = { "releases.resolveRuntime.v1": async () => ({ ...resolved("rt-1"), planOfReview }) };
      await lab.item(reviewed("default"), calls, async (item) => {
        await item.until("approval pending", approvalPending);
        const starts = (await item.runStarts()).slice(1).map(({ assignmentId }) => assignmentId);
        expect<unknown>(starts).toEqual(kind === "item" ? ["review-1-design"] : []);
        await item.resolveApproval("approved");
        expect((await item.result()).item.tag).toBe("closed");
      });
    });
  }

  // The reviewer may already have handed in a result when its runtime is revoked.
  it("a completed review is repeated when its runtime is revoked during assessment", async () => {
    const waiting = Promise.withResolvers<void>();
    let first = true;
    const calls: Fakes = {
      "releases.resolveRuntime.v1": async ({ trigger }) =>
        trigger.variant === "runtime_revoked" ? resolved("rt-2", 2) : resolved("rt-1"),
      "pipeline.assessStage.v1": async ({ requestId, ...stageOf }) => {
        if (stageOf.stageId === "review" && first) {
          first = false;
          await waiting.promise;
        }
        return { variant: "passed", evidence: { ...stageOf, assessmentRef: requestId, outputs: [], checkpoints: [] } };
      },
    };
    await lab.item(reviewed("default"), calls, async (item) => {
      await item.called("pipeline.assessStage.v1", 2);
      await item.signal("pipeline.runtimeRevoked.v1", {
        revocationId: "revo-1",
        componentDigest: DIGEST,
        scope: { projectId: PROJECT },
        effectiveAt: AT,
        affectedManifestRefs: ["rt-1"],
      });
      waiting.resolve();
      await item.until("approval pending", approvalPending);
      const reviews = (await item.runStarts()).filter((run) => run.assignmentId === "review-1");
      expect(reviews.map((run) => run.stageRuntime.runtimeManifestRef)).toStrictEqual(["rt-1", "rt-2"]);
      await item.resolveApproval("approved");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  it("a review without the evidence of its stage leads to the owner", async () => {
    const finding: Fakes = {
      "pipeline.assessStage.v1": async ({ requestId, ...stageOf }) =>
        stageOf.stageId === "review"
          ? { variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: "no_change_summary" }
          : { variant: "passed", evidence: { ...stageOf, assessmentRef: requestId, outputs: [], checkpoints: [] } },
    };
    await lab.item(reviewed("default"), finding, delivers);
  });

  it("a review that shows a protected value ends the item", async () => {
    await lab.item(reviewed("shows"), {}, async (item) => {
      expect((await item.result()).item).toMatchObject({
        tag: "failed",
        reasonRef: "protected_value_shown",
      });
    });
  });

  // Why: even a review the stage could skip has to explain why its end is unknown.
  it("a journal outage during review ends the item with its own reason", async () => {
    await lab.item(reviewed("journal_unread"), {}, async (item) => {
      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "journal_unread" });
    });
  });

  it("a review whose provider is gone is ended, and the owner is asked", async () => {
    await lab.item(reviewed("held"), {}, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      const ask = { projectId: PROJECT, assignmentId: "review-1", runId, commandKey: crypto.randomUUID() };
      await item.signal("pipeline.successorRequested.v1", ask);
      await delivers(item);
      expect(await item.child(`run/${runId}`)).toBe("COMPLETED");
    });
  });

  const limited = (profile: string) => reviewed(profile, { timeLimitMs: 30 * 60_000 });
  const cancels = async (item: Item) =>
    (await item.sent()).filter(({ payload }) => JSON.stringify(payload).includes("stage_time_over"));

  // Why: at the provider's limit a run waits until the limit resets, which can take days.
  it("a review is ended after 30 minutes, not before and not later, and the owner is asked", async () => {
    await lab.item(limited("held"), {}, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      await item.sleep("29 minutes");
      expect((await item.state()).runs).toStrictEqual(runs);
      expect(await item.sent()).toStrictEqual([]);
      await item.sleep("2 minutes");
      expect(await item.sent()).toStrictEqual([
        {
          to: `run/${runId}`,
          name: "session.runCommand.v1",
          payload: { projectId: PROJECT, kind: "cancel", causeRef: "stage_time_over" },
        },
      ]);
      await delivers(item);
    });
  });

  // Why: the time bounds how long an agent may work on the change, and a pause must not hand it more.
  it("a pause doesn't lengthen the time of a review", async () => {
    await lab.item(limited("held"), {}, async (item) => {
      await item.until("the review runs", reviewRuns);
      await item.command({ variant: "pause" });
      await item.sleep("29 minutes");
      if ((await cancels(item)).length !== 0) expect.unreachable();
      await item.sleep("2 minutes");
      if ((await cancels(item)).length !== 1) expect.unreachable();
      const { item: paused, stage: at } = await item.until("the run ended", ({ runs }) => !Object.keys(runs).length);
      if (paused.tag !== "paused") expect.unreachable();
      if (at?.traversal.stageId !== "review") expect.unreachable();
      await item.command({ variant: "resume" });
      await delivers(item);
    });
  });

  // Why: nothing of the review may still work when the change ships. A run returns a result after its cancel only if it
  // had completed before, so throwing that away would lose a review that was in time, also one that says no.
  for (const profile of ["lingers", "held"])
    it(`the item waits for the end of a review that is over, and ${profile === "lingers" ? "counts the result of one that had completed" : "has none of one that was cancelled"}`, async () => {
      const assessed: string[] = [];
      const counting: Fakes = {
        "pipeline.assessStage.v1": async ({ requestId, ...stageOf }) => {
          assessed.push(stageOf.stageId);
          return {
            variant: "passed",
            evidence: { ...stageOf, assessmentRef: requestId, outputs: [], checkpoints: [] },
          };
        },
      };
      await lab.item(limited(profile), counting, async (item) => {
        await item.until("the review runs", reviewRuns);
        await item.sleep("29 minutes");
        await item.sleep("2 minutes");
        if ((await cancels(item)).length !== 1) expect.unreachable();
        if (profile === "lingers") {
          if ((await item.state()).stage?.traversal.stageId !== "review") expect.unreachable();
          await item.finishRun("review-1");
        }
        await delivers(item);
        if (!assessed.includes("implement")) expect.unreachable();
        expect(assessed.includes("review")).toBe(profile === "lingers");
      });
    });

  // Why: nobody can list every way in which a run can fail. Only its own word lets the item go on without it.
  for (const profile of [
    "breaks",
    "unproven_gives_up",
    "unproven_moves",
    "unproven_puzzles",
    "unproven_misfits",
    "unproven_quota_reset_too_far",
  ])
    it(`a review that ends as "${profile}" ends the item`, async () => {
      await lab.item(reviewed(profile), {}, async (item) => {
        const end = await item.until("failure or approval", (s) => s.item.tag === "failed" || approvalPending(s));
        expect(end.item).toMatchObject({ tag: "failed", reasonRef: "run_end_unproven" });
      });
    });

  for (const [profile, reasonRef] of [
    ["shows_late", "protected_value_shown"],
    ["unproven_held", "run_end_unproven"],
  ] as const)
    it(`a review that is over and then ends with ${reasonRef} ends the item`, async () => {
      await lab.item(limited(profile), {}, async (item) => {
        await item.until("the review runs", reviewRuns);
        await item.sleep("29 minutes");
        if ((await item.state()).item.tag !== "running") expect.unreachable();
        await item.sleep("2 minutes");
        expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef });
      });
    });

  // Why: the owner cancelled for another reason, and would never learn that an agent saw a login.
  it("a review that shows a protected value while the item is cancelled is the reason of its end", async () => {
    await lab.item(limited("shows_late"), {}, async (item) => {
      await item.until("the review runs", reviewRuns);
      await item.command({ variant: "cancel", reasonRef: "owner_cancelled" });
      const { item: ended, lastEscalation } = await item.result();
      expect([ended.tag, lastEscalation]).toStrictEqual(["cancelled", "protected_value_shown"]);
    });
  });

  // Why: the same for an item whose own workflow fails. It handles no result any more, so it has to keep the reason.
  it("a review that shows a protected value while the item's workflow fails is the reason of its end", async () => {
    const refused: Fakes = {
      "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
        if (toState === "paused") throw ApplicationFailure.nonRetryable("refused", "invalid_request");
        return { itemId, revision: expectedRevision + 1, recordedAt: AT };
      },
    };
    await lab.item(limited("shows_late"), refused, async (item) => {
      await item.until("the review runs", reviewRuns);
      const paused = item.command({ variant: "pause" }).catch(() => {});
      await expect(item.result()).rejects.toThrow();
      await paused;
      expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({
        toState: "failed",
        reasonRef: "protected_value_shown",
      });
    });
  });

  // Why: the owner's pause is stored first, and that waits for storage as long as it takes. The agent must not go on
  // with the change meanwhile.
  it("a review whose time is over ends while a pause can't be stored", async () => {
    let refusals = 0;
    const away: Fakes = {
      "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
        // The test server skips time only while no activity runs, so the outage lies between two tries.
        if (toState === "paused" && ++refusals === 1)
          throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "3 hours" });
        return { itemId, revision: expectedRevision + 1, recordedAt: AT };
      },
    };
    await lab.item(limited("held"), away, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      const paused = item.command({ variant: "pause" });
      await lab.env.idle();
      expect(refusals).toBeGreaterThan(0);
      await item.sleep("29 minutes");
      expect(await item.child(`run/${runId}`)).toBe("RUNNING");
      await item.sleep("3 minutes");
      expect(await item.child(`run/${runId}`)).toBe("COMPLETED");
      if (refusals !== 1) expect.unreachable();
      await item.sleep("3 hours");
      await paused;
      await item.command({ variant: "resume" });
      await delivers(item);
    });
  });

  // Why: the item may have given the review up already, for another reason, and hang on a job before it tells the run.
  it("a review that was given up ends once its time is over, also while its leases can't be released", async () => {
    let pauses = 0;
    let releases = 0;
    const away: Fakes = {
      // A short outage, so that both requests of the run wait behind the pause and are taken up one after the other.
      "pipeline.recordTransition.v1": async ({ itemId, toState, expectedRevision = 0 }) => {
        if (toState === "paused" && ++pauses === 1)
          throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "5 minutes" });
        return { itemId, revision: expectedRevision + 1, recordedAt: AT };
      },
      "lease.release.v1": async () => {
        if (pauses > 0 && ++releases === 1)
          throw ApplicationFailure.create({ message: "no connection", nextRetryDelay: "3 hours" });
        return RELEASED;
      },
    };
    await lab.item(limited("held"), away, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      const paused = item.command({ variant: "pause" });
      await lab.env.idle();
      expect(pauses).toBeGreaterThan(0);
      const of = { projectId: PROJECT, assignmentId: "review-1" };
      await item.signal("pipeline.successorRequested.v1", { ...of, runId, commandKey: crypto.randomUUID() });
      await item.signal("pipeline.humanStepRequested.v1", { ...of, stepId: "hs_1" });
      await item.sleep("29 minutes");
      await paused;
      if (releases !== 1) expect.unreachable();
      expect(await item.child(`run/${runId}`)).toBe("RUNNING");
      await item.sleep("3 minutes");
      expect(await item.child(`run/${runId}`)).toBe("COMPLETED");
      if (releases !== 1) expect.unreachable();
    });
  });

  // Why: a run that has to leave its provider can wait for a person at that moment. Once the step is done, its task
  // would start again, with the provider that is gone.
  for (const ending of ["the provider is gone", "the time is over"] as const)
    it(`a step that the review asked for is withdrawn when ${ending}, and the review doesn't start again`, async () => {
      await lab.item(limited("held"), {}, async (item) => {
        const { runs } = await item.until("the review runs", reviewRuns);
        const [runId = ""] = Object.keys(runs);
        const stepId = `hs_${ending.replaceAll(" ", "_")}`;
        await item.signal("pipeline.humanStepRequested.v1", { projectId: PROJECT, stepId, assignmentId: "review-1" });
        await item.until("the review waits", ({ tasks }) =>
          Object.values(tasks).some(({ tag }) => tag === "waiting_human_step"),
        );
        if (ending === "the time is over") {
          await item.sleep("29 minutes");
          await item.sleep("2 minutes");
        } else {
          const ask = { projectId: PROJECT, assignmentId: "review-1", runId, commandKey: crypto.randomUUID() };
          await item.signal("pipeline.successorRequested.v1", ask);
        }
        await item.withdrawn(stepId);
        await item.closeStep(stepId, "review-1");
        await delivers(item);
      });
    });
});
