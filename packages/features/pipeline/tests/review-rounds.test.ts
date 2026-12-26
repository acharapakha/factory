// A change that is reviewed, and then joined with a target branch that moved or sent back by the owner. In a process of
// its own for the reason that ship-stage.test.ts gives.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import { approvalPending, approve, restless, sendBack } from "./code-host.ts";
import { type Item, Lab, PROJECT, shippedType, stage, task } from "./harness.ts";

describe("the shipped type with a review, beside a join and a return", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const reviewed = (profile = "default") => ({
    stagePlans: { ...stagePlans, review: { ...stage(task("review-1", profile)), timeLimitMs: 30 * 60_000 } },
    workDefinition: entry.definition,
  });
  const MERGED = (operation: string) => ["push", "pr", "merge"].map((step) => `op-key-${operation} ${step}`);
  /** The stages in the order in which the item went through them. */
  const passes = (item: Item) =>
    (item.inputs("pipeline.assessStage.v1") as { stageId: string }[]).map(({ stageId }) => stageId);
  /** The run of the review's pass number `pass`, as soon as it is at work. */
  const reviewRun = async (item: Item, pass: number) => {
    const at = ({ stage: now, heldTurnSlots, edgeCounters }: WorkItemSnapshot) =>
      now?.traversal.stageId === "review" && heldTurnSlots === 1 && (edgeCounters.ship_sent_back ?? 0) === pass - 1;
    const { runs } = await item.until(`review ${pass} runs`, at);
    return Object.keys(runs)[0] ?? assert.fail("the review has no run");
  };
  const cancelsOf = async (item: Item, runId: string) =>
    (await item.sent()).filter(
      ({ to, payload }) => to === `run/${runId}` && JSON.stringify(payload).includes("stage_time_over"),
    ).length;

  // Why: nothing leads from the ship stage to a review but the owner's return. A join that began one would spend the
  // passes of the owner's returns, and the owner would wait for an answer that decides nothing.
  test("reviewed, joined, approved and shipped: the join starts no second review", async () => {
    const { host, fakes } = restless(1, "gate");
    await lab.item(reviewed(), fakes, async (item) => {
      await approve(item, "appr-1.2");
      const { item: ended, edgeCounters } = await item.result();
      assert.equal(ended.tag, "closed");
      assert.deepEqual(host.sent, MERGED("1.2"));
      assert.deepEqual(edgeCounters, { impl_passed: 1, review_passed: 1, ship_passed: 1 });
      assert.equal((await item.runStarts()).length, 2);
    });
  });

  // Why: the corrected change is another one, so what was said about the first says nothing about it. This is the longest
  // way through the type: with one transition less in its limits, the second return would end the ticket.
  test("sent back twice, reviewed each time, joined and shipped, and a third return ends the ticket", async () => {
    for (const third of ["approved", "sent back"] as const) {
      const back = restless(0, "gate");
      await lab.item(reviewed(), back.fakes, async (item) => {
        await sendBack(item, back, "appr-1", 0);
        await sendBack(item, back, "appr-1-next", 1);
        const last = "appr-1-next-next";
        if (third === "approved") await approve(item, last);
        else await sendBack(item, back, last, 0);
        const { item: ended, edgeCounters } = await item.result();
        const rounds = { impl_passed: 3, review_passed: 3 };
        if (third === "approved") {
          assert.equal(ended.tag, "closed");
          assert.deepEqual(edgeCounters, { ...rounds, ship_sent_back: 2, ship_passed: 1 });
          assert.deepEqual(back.host.sent, MERGED("3.2"));
        } else {
          assert.partialDeepStrictEqual(ended, { tag: "failed", reasonRef: "sent_back" });
          assert.deepEqual(back.host.sent, []);
        }
        const round = ["implement", "review"];
        assert.deepEqual(
          passes(item).filter((stageId) => stageId !== "ship"),
          [...round, ...round, ...round],
        );
        assert.equal((await item.runStarts()).length, 6);
      });
    }
  });

  // Why: the limit counts from the beginning of a pass. A second review that got only what the first one left would be
  // cut off, and one whose first pass was given up would be over before it began.
  test("the review of a corrected change has the whole time again, and a pause gives it no more", async () => {
    const back = restless(0, "gate");
    await lab.item(reviewed("held"), back.fakes, async (item) => {
      const first = await reviewRun(item, 1);
      await item.sleep("29 minutes");
      await item.sleep("2 minutes");
      assert.equal(await cancelsOf(item, first), 1);
      await sendBack(item, back, "appr-1", 0);
      const second = await reviewRun(item, 2);
      assert.notEqual(second, first);
      await item.command({ variant: "pause" });
      await item.sleep("29 minutes");
      assert.equal(await cancelsOf(item, second), 0);
      await item.sleep("2 minutes");
      assert.equal(await cancelsOf(item, second), 1);
      await item.until("the run ended", ({ runs }) => !Object.keys(runs).length);
      await item.command({ variant: "resume" });
      await approve(item, "appr-1-next");
      const { item: ended, edgeCounters } = await item.result();
      assert.equal(ended.tag, "closed");
      assert.deepEqual([edgeCounters.review_failed, edgeCounters.review_passed], [2, undefined]);
      assert.deepEqual(back.host.sent, MERGED("2"));
      assert.equal(await cancelsOf(item, first), 1);
    });
  });

  // Why: a review that is given up leads to the owner in whatever pass, and no pass takes the one before it for its own.
  test("a review whose provider is gone is given up in one pass, and the next pass is reviewed", async () => {
    const back = restless(0, "gate");
    await lab.item(reviewed("held"), back.fakes, async (item) => {
      const give = async (runId: string) =>
        item.signal("pipeline.successorRequested.v1", {
          projectId: PROJECT,
          assignmentId: "review-1",
          runId,
          commandKey: crypto.randomUUID(),
        });
      const first = await reviewRun(item, 1);
      await give(first);
      await sendBack(item, back, "appr-1", 0);
      const second = await reviewRun(item, 2);
      // A repeat about the first run can come late. It must not end the review that is at work now.
      await give(first);
      await item.sleep("10 minutes");
      assert.equal(await item.child(`run/${second}`), "RUNNING");
      await give(second);
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
    });
  });

  test("a cancel ends the review of a corrected change, and nothing ships", async () => {
    const back = restless(0, "gate");
    await lab.item(reviewed("held"), back.fakes, async (item) => {
      const first = await reviewRun(item, 1);
      await item.sleep("29 minutes");
      await item.sleep("2 minutes");
      assert.equal(await item.child(`run/${first}`), "COMPLETED");
      await sendBack(item, back, "appr-1", 0);
      const second = await reviewRun(item, 2);
      await item.command({ variant: "cancel", reasonRef: "owner_cancelled" });
      const { item: ended } = await item.result();
      assert.equal(ended.tag, "cancelled");
      assert.equal(await item.child(`run/${second}`), "COMPLETED");
      assert.equal(approvalPending(await item.state()), false);
      assert.deepEqual(back.host.sent, []);
    });
  });
});
