import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ItemId } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve } from "./code-host.ts";
import { Lab, SHIP } from "./harness.ts";

let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const stagePlans = { ship: SHIP };
const verify = "gate.verifyMain.v1";
const start = "intake.startRepair.v1";
const poll = "gate.verifyRepair.v1";
const red = { variant: "failed", check: "unit", cause: "caused_here" } as const;
const repairItemId = "repair-example" as ItemId;
const started = { variant: "started", repairItemId } as const;
const repairing = { [verify]: async () => red, [start]: async () => started };

for (const variant of ["repaired", "failed"] as const) {
  test(`an independent repair ends as ${variant}`, async () => {
    let polls = 0;
    await lab.item(
      { stagePlans },
      { ...repairing, [poll]: async () => ({ variant: polls++ === 0 ? "waiting" : variant }) },
      async (item) => {
        await approve(item, "appr-1");
        const result = await item.result();
        assert.deepEqual(item.inputs(start), item.inputs(verify));
        assert.equal(item.inputs(start).length, 1);
        assert.equal(polls, 2);
        assert.partialDeepStrictEqual(item.inputs(poll)[0], { repairItemId });
        assert.equal(result.item.tag, variant === "repaired" ? "closed" : "failed");
        assert.equal(result.lastEscalation, variant === "repaired" ? null : "main_red:unit:repair-example");
        assert.equal(item.inputs("pipeline.assessStage.v1").length, variant === "repaired" ? 1 : 0);
      },
    );
  });
}
test("a cancel leaves the repair running without another poll", async () => {
  await lab.item({ stagePlans }, { ...repairing, [poll]: async () => ({ variant: "waiting" }) }, async (item) => {
    await approve(item, "appr-1");
    await item.called(poll);
    await item.command({ variant: "cancel" });
    const result = await item.result();
    assert.equal(result.item.tag, "cancelled");
    assert.equal(result.lastEscalation, "cancelled_after_merge");
    assert.equal(item.inputs(poll).length, 1);
  });
});
test("a lost start answer is recovered by asking for the same repair again", async () => {
  let stored: typeof started | undefined;
  await lab.item(
    { stagePlans },
    {
      [verify]: async () => red,
      [start]: async () => {
        if (stored) return stored;
        stored = started;
        throw ApplicationFailure.nonRetryable("lost answer");
      },
      [poll]: async () => ({ variant: "repaired" }),
    },
    async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      const [request] = item.inputs(verify);
      assert.deepEqual(item.inputs(start), [request, request]);
      assert.partialDeepStrictEqual(item.inputs(poll)[0], { repairItemId });
    },
  );
});
test("a refusal after draining leaves the original merged and red", async () => {
  let starts = 0;
  await lab.item(
    { stagePlans },
    { ...repairing, [start]: async () => ({ variant: "refused", reason: starts++ === 0 ? "draining" : "ineligible" }) },
    async (item) => {
      await approve(item, "appr-1");
      const result = await item.result();
      assert.equal(result.item.tag, "failed");
      assert.equal(result.lastEscalation, "main_red:unit");
      assert.equal(starts, 2);
      assert.equal(item.inputs(poll).length, 0);
    },
  );
});
test("changed evidence sends the merge back to verification", async () => {
  let reads = 0;
  await lab.item(
    { stagePlans },
    {
      [verify]: async () => (reads++ === 0 ? red : { variant: "passed" }),
      [start]: async () => ({ variant: "refused", reason: "evidence_changed" }),
    },
    async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(reads, 2);
    },
  );
});
test("an old red history without the repair marker replays even with a recorded cause", async () => {
  await lab.item({ stagePlans }, { [verify]: async () => ({ ...red, cause: "unknown" }) }, async (item) => {
    await approve(item, "appr-1");
    assert.equal((await item.result()).lastEscalation, "main_red:unit");
    const history = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).fetchHistory();
    const payload = history.events
      ?.map((e) => e.activityTaskCompletedEventAttributes?.result?.payloads?.[0])
      .find((p) => p?.data && Buffer.from(p.data).toString().includes('"check":"unit"'));
    assert.ok(payload);
    payload.data = Buffer.from(JSON.stringify(red));
    await lab.replay(history);
  });
});

test("a pause holds delivery while the repair finishes", async () => {
  let polls = 0;
  await lab.item(
    { stagePlans },
    { ...repairing, [poll]: async () => ({ variant: polls++ === 0 ? "waiting" : "repaired" }) },
    async (item) => {
      await approve(item, "appr-1");
      await item.called(poll);
      await item.command({ variant: "pause" });
      await item.sleep("2 minutes");
      const state = await item.until("proof", (s) => s.shipPhase === "shipped");
      assert.equal(state.item.tag, "paused");
      assert.equal(state.heldTurnSlots, 0);
      await item.command({ variant: "resume" });
      assert.equal((await item.result()).item.tag, "closed");
    },
  );
});
