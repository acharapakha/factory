// A stage whose agent only reads the finished change, between the work and its shipping. In a file and so a process of its
// own, because the SDK keeps memory for every worker.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { type Item, Lab, PROJECT, shippedType, stage, task } from "./harness.ts";

const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";
const reviewRuns = (state: WorkItemSnapshot) =>
  state.stage?.traversal.stageId === "review" && state.heldTurnSlots === 1;

// Why: the change is finished when its review begins, so no end of that review may lose it. Only a protected value
// still ends the item, because the owner has to find out how the agent got it.
describe("the shipped type with a review", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const reviewed = (profile: string, plan = {}) => ({
    stagePlans: { ...stagePlans, review: { ...stage(task("review-1", profile)), ...plan } },
    workDefinition: entry.definition,
  });
  const delivers = async (item: Item) => {
    await item.until("approval pending", approvalPending);
    await item.resolveApproval("approved");
    assert.equal((await item.result()).item.tag, "closed");
    assert.equal((await item.runStarts()).length, 2);
  };

  for (const profile of ["default", "gives_up", "breaks", "moves", "puzzles", "misfits"])
    test(`a review that ends as "${profile}" leads to the owner`, async () => {
      await lab.item(reviewed(profile), {}, delivers);
    });

  test("a review without the evidence of its stage leads to the owner", async () => {
    const finding: Fakes = {
      "pipeline.assessStage.v1": async ({ requestId, ...stageOf }) =>
        stageOf.stageId === "review"
          ? { variant: "finding", findingId: requestId, kind: "local_fix", reasonRef: "no_change_summary" }
          : { variant: "passed", evidence: { ...stageOf, assessmentRef: requestId, outputs: [], checkpoints: [] } },
    };
    await lab.item(reviewed("default"), finding, delivers);
  });

  test("a review that shows a protected value ends the item", async () => {
    await lab.item(reviewed("shows"), {}, async (item) => {
      assert.partialDeepStrictEqual((await item.result()).item, {
        tag: "failed",
        reasonRef: "protected_value_shown",
      });
    });
  });

  test("a review whose provider is gone is ended, and the owner is asked", async () => {
    await lab.item(reviewed("held"), {}, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      const ask = { projectId: PROJECT, assignmentId: "review-1", runId, commandKey: crypto.randomUUID() };
      await item.signal("pipeline.successorRequested.v1", ask);
      await delivers(item);
      assert.equal(await item.child(`run/${runId}`), "COMPLETED");
    });
  });

  // Why: at the provider's limit a run waits until the limit resets, which can take days.
  test("a review is ended when its time is over, not before, and the owner is asked", async () => {
    await lab.item(reviewed("held", { timeLimitMs: 30 * 60_000 }), {}, async (item) => {
      const { runs } = await item.until("the review runs", reviewRuns);
      const [runId = ""] = Object.keys(runs);
      await item.sleep("10 minutes");
      assert.deepEqual((await item.state()).runs, runs);
      await item.sleep("3 hours");
      await delivers(item);
      assert.deepEqual(await item.sent(), [
        {
          to: `run/${runId}`,
          name: "session.runCommand.v1",
          payload: { projectId: PROJECT, kind: "cancel", causeRef: "stage_time_over" },
        },
      ]);
    });
  });
});
