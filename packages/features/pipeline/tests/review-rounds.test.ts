// A change that is reviewed, and then joined with a target branch that moved or sent back by the owner. In a process of
// its own for the reason that ship-stage.test.ts gives.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import { approvalPending, approve, restless, sendBack } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { approvalScope, type Item, Lab, PROJECT, shippedType, stage, task } from "./harness.ts";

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
      now?.traversal.stageId === "review" &&
      heldTurnSlots === 1 &&
      (edgeCounters.ship_sent_back ?? 0) + (edgeCounters.ship_review_again ?? 0) === pass - 1;
    const { runs } = await item.until(`review ${pass} runs`, at);
    return Object.keys(runs)[0] ?? assert.fail("the review has no run");
  };
  const cancelsOf = async (item: Item, runId: string) =>
    (await item.sent()).filter(
      ({ to, payload }) => to === `run/${runId}` && JSON.stringify(payload).includes("stage_time_over"),
    ).length;

  // Why: only the gate knows whether the review was of an earlier commit. Without its word nothing is reviewed again.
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

  /** Each shared move displaces one review. Only the desk signals approval, even for an automatic yes. */
  function moving(shared: number, scenario?: "after push" | "doubt", afterPush = scenario === "after push") {
    const { host, fakes } = restless(0, "gate");
    const assess = fakes["gate.assess.v1"];
    const dispatch = fakes["effect.dispatch.v1"];
    assert.ok(assess && dispatch);
    let joined = false;
    const calls: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId } = request;
        if (afterPush && host.base === 1 && stepId === "merge") {
          joined = true;
          return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
        }
        return dispatch(request);
      },
      "gate.assess.v1": async (request) => {
        if (!joined && shared && (scenario !== "doubt" || host.head === host.base) && (!afterPush || host.base > 1)) {
          joined = true;
          return { variant: "failed", assessmentRef: "move", reasonCode: "head_moved" };
        }
        const verdict = await assess(request);
        if (verdict.variant !== "owner_required") return verdict;
        if (!joined)
          return scenario === "doubt" && host.base > host.head ? { ...verdict, reasons: ["unfavourable"] } : verdict;
        joined = false;
        shared--;
        return { ...verdict, reviewAfterJoin: true };
      },
    };
    return { host, calls };
  }

  // Why: a new review spends neither a writer return nor an approval. A proved push survives the stage boundary.
  for (const pushed of [false, true])
    test(`the joined change is reviewed and approved automatically, push before join ${pushed}`, async () => {
      const { host, calls } = moving(1, pushed ? "after push" : undefined);
      const open = calls["approval.request.v1"];
      assert.ok(open);
      const desk: Fakes = {
        ...calls,
        // The broker voids the first approval when it refuses the merge on a moved target.
        "approval.readAnswer.v1": async ({ approvalId }) =>
          pushed && host.base > 1 && approvalId === "appr-1"
            ? {
                variant: "resolved",
                resolved: {
                  projectId: PROJECT,
                  approvalId,
                  scopeDigest: approvalScope(approvalId).scopeDigest,
                  state: "voided",
                  voidCause: "target_changed",
                },
              }
            : { variant: "none" },
        "approval.request.v1": async (request) => {
          const result = await open(request);
          assert.ok(request.variant === "open");
          const { approvalId, scopeDigest } = request.approvalScope;
          await lab.env.client.workflow
            .getHandle(`wi/${request.scope.itemId}`)
            .signal("pipeline.approvalResolved.v1", { projectId: PROJECT, approvalId, scopeDigest, state: "approved" });
          return result;
        },
      };
      await lab.item({ ...reviewed(), historySoftLimit: 1 }, desk, async (item) => {
        const end = await item.result();
        assert.equal(end.item.tag, "closed");
        assert.deepEqual(end.edgeCounters, { impl_passed: 1, review_passed: 2, ship_review_again: 1, ship_passed: 1 });
        assert.equal(item.inputs("gate.joinBase.v1").length, 1);
        assert.equal(item.inputs("approval.request.v1").length, pushed ? 2 : 1);
        assert.deepEqual(host.sent, [...(pushed ? MERGED("1").slice(0, 2) : []), ...MERGED("1.2")]);
      });
    });

  // Every new target displaces one review. Only the objections spend writer returns.
  for (const pushed of [false, true])
    test(`an objection to the joined change goes back, is corrected, reviewed and shipped, push before join ${pushed}`, async () => {
      const { host, calls } = moving(1, "doubt", pushed);
      const gate: Fakes = {
        ...calls,
        "gate.returnReview.v1": async () =>
          host.base > host.head
            ? { variant: "returned", number: host.head++, ref: "finding-1" }
            : { variant: "not_needed" },
      };
      await lab.item({ ...reviewed(), historySoftLimit: 1 }, gate, async (item) => {
        await item.called("approval.request.v1");
        if (pushed) {
          await approve(item, "appr-1");
          await item.called("approval.request.v1", 2);
        }
        await approve(item, pushed ? "appr-1-next" : "appr-2.2");
        const end = await item.result();
        assert.equal(end.item.tag, "closed");
        assert.deepEqual(end.edgeCounters, {
          impl_passed: 2,
          review_passed: 3,
          ship_review_again: 1,
          ship_sent_back: 1,
          ship_passed: 1,
        });
        assert.equal(item.inputs("gate.joinBase.v1").length, 1);
        assert.equal(item.inputs("approval.request.v1").length, pushed ? 2 : 1);
        assert.deepEqual(host.sent, [...(pushed ? MERGED("1").slice(0, 2) : []), ...MERGED("2.2")]);
      });
    });

  for (const spent of [true, false])
    test(`an objection to the joined change ends the ticket when the return is ${spent ? "spent" : "withheld"}`, async () => {
      const { host, calls } = moving(spent ? 3 : 1, "doubt");
      const gate: Fakes = {
        ...calls,
        "gate.returnReview.v1": async () =>
          spent ? { variant: "returned", number: host.head++, ref: "finding" } : { variant: "not_needed" },
      };
      await lab.item(reviewed(), gate, async (item) => {
        const end = await item.result();
        assert.partialDeepStrictEqual(end.item, { tag: "failed", reasonRef: "review_objected" });
        assert.equal(end.edgeCounters.ship_sent_back ?? 0, spent ? 2 : 0);
        assert.equal(end.edgeCounters.review_passed, spent ? 6 : 2);
        assert.equal(item.inputs("gate.returnReview.v1").length, spent ? 2 : 1);
        assert.deepEqual(item.inputs("approval.request.v1"), []);
        assert.deepEqual(host.sent, []);
      });
    });

  // Without a return edge there is no patch marker. Replay the old stop with the current edge available.
  test("an objection to the joined change replays without a return marker", async () => {
    const { calls } = moving(1, "doubt");
    const start = reviewed();
    start.workDefinition = {
      ...entry.definition,
      edges: entry.definition.edges.filter((edge) => edge.onOutcome !== "sent_back"),
    };
    await lab.item(start, calls, async (item) => {
      assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "review_objected" });
      assert.deepEqual(item.inputs("gate.returnReview.v1"), []);
      await lab.replayWithDefinition(item, entry.definition);
    });
  });

  // Why: an old definition and a spent allowance must both leave a live request for a person.
  for (const [why, moves, returns] of [
    ["old definition", 1, 0],
    ["limit", 4, 3],
  ] as const)
    test(`approval waits after a join with ${why}`, async () => {
      const { host, calls } = moving(moves);
      const start = reviewed();
      if (!returns)
        start.workDefinition = {
          ...entry.definition,
          edges: entry.definition.edges.filter((e) => e.onOutcome !== "review_after_join"),
          limits: { maxTransitions: 8 },
        };
      await lab.item(start, calls, async (item) => {
        const state = await item.until("approval waits", approvalPending);
        assert.equal(state.edgeCounters.review_passed, returns + 1);
        // The state says "waiting" just before the request is sent.
        await item.called("approval.request.v1");
        assert.equal(item.inputs("approval.request.v1").length, 1);
        assert.deepEqual(host.sent, []);
        await approve(item, `appr-1.${moves + 1}`);
        assert.equal((await item.result()).item.tag, "closed");
      });
    });

  // Why: no approval exists during this review. A late no cannot decide a future request. The owner's actual no ends it.
  for (const cancel of [true, false])
    test(cancel ? "cancel closes the second review" : "only a no for the joined change ends it", async () => {
      const { host, calls } = moving(1);
      await lab.item(reviewed("held"), calls, async (item) => {
        await reviewRun(item, 1);
        await item.finishRun("review-1");
        const second = await reviewRun(item, 2);
        assert.equal(item.inputs("approval.request.v1").length, 0);
        if (cancel) await item.command({ variant: "cancel", reasonRef: "owner_cancelled" });
        else {
          await item.resolveApproval("denied");
          await item.finishRun("review-1");
          const { approval } = await item.until("joined request", approvalPending);
          assert.ok(approval);
          await item.resolveApproval("denied", { approvalId: approval.approvalId, scopeDigest: approval.scopeDigest });
        }
        assert.partialDeepStrictEqual(
          (await item.result()).item,
          cancel ? { tag: "cancelled" } : { tag: "failed", reasonRef: "rejected" },
        );
        assert.equal(await item.child(`run/${second}`), "COMPLETED");
        assert.deepEqual(host.sent, []);
      });
    });

  // Why: a writer return gets its own fresh review and has an independent limit.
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
