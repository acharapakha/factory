import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { ItemId } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve } from "./code-host.ts";
import { Lab, SHIP } from "./harness.ts";

let lab: Lab;

const stagePlans = { ship: SHIP };
const verify = "gate.verifyMain.v1";
const start = "intake.startRepair.v1";
const poll = "gate.verifyRepair.v1";
const red = { variant: "failed", check: "unit", cause: "caused_here" } as const;
const repairItemId = "repair-example" as ItemId;
const started = { variant: "started", repairItemId } as const;
const repairing = { [verify]: async () => red, [start]: async () => started };

describe("main repair", () => {
  beforeAll(async () => {
    lab = await Lab.open();
  });

  afterAll(() => lab.env.teardown());

  for (const variant of ["repaired", "failed"] as const) {
    it(`an independent repair ends as ${variant}`, async () => {
      let polls = 0;
      await lab.item(
        { stagePlans },
        { ...repairing, [poll]: async () => ({ variant: polls++ === 0 ? "waiting" : variant }) },
        async (item) => {
          await approve(item, "appr-1");
          const result = await item.result();
          expect(item.inputs(start)).toStrictEqual(item.inputs(verify));
          expect(item.inputs(start).length).toBe(1);
          expect(polls).toBe(2);
          expect(item.inputs(poll)[0]).toMatchObject({ repairItemId });
          expect(result.item.tag).toBe(variant === "repaired" ? "closed" : "failed");
          expect(result.lastEscalation).toBe(variant === "repaired" ? null : "main_red:unit:repair-example");
          expect(item.inputs("pipeline.assessStage.v1").length).toBe(variant === "repaired" ? 1 : 0);
        },
      );
    });
  }

  it("a cancel leaves the repair running without another poll", async () => {
    await lab.item({ stagePlans }, { ...repairing, [poll]: async () => ({ variant: "waiting" }) }, async (item) => {
      await approve(item, "appr-1");
      await item.called(poll);
      await item.command({ variant: "cancel" });
      const result = await item.result();
      expect(result.item.tag).toBe("cancelled");
      expect(result.lastEscalation).toBe("cancelled_after_merge");
      expect(item.inputs(poll).length).toBe(1);
    });
  });

  it("a lost start answer is recovered by asking for the same repair again", async () => {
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
        expect((await item.result()).item.tag).toBe("closed");
        const [request] = item.inputs(verify);
        expect(item.inputs(start)).toStrictEqual([request, request]);
        expect(item.inputs(poll)[0]).toMatchObject({ repairItemId });
      },
    );
  });

  it("a refusal after draining leaves the original merged and red", async () => {
    let starts = 0;
    await lab.item(
      { stagePlans },
      {
        ...repairing,
        [start]: async () => ({ variant: "refused", reason: starts++ === 0 ? "draining" : "ineligible" }),
      },
      async (item) => {
        await approve(item, "appr-1");
        const result = await item.result();
        expect(result.item.tag).toBe("failed");
        expect(result.lastEscalation).toBe("main_red:unit");
        expect(starts).toBe(2);
        expect(item.inputs(poll).length).toBe(0);
      },
    );
  });

  it("changed evidence sends the merge back to verification", async () => {
    let reads = 0;
    await lab.item(
      { stagePlans },
      {
        [verify]: async () => (reads++ === 0 ? red : { variant: "passed" }),
        [start]: async () => ({ variant: "refused", reason: "evidence_changed" }),
      },
      async (item) => {
        await approve(item, "appr-1");
        expect((await item.result()).item.tag).toBe("closed");
        expect(reads).toBe(2);
      },
    );
  });

  it("a pause holds delivery while the repair finishes", async () => {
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
        expect(state.item.tag).toBe("paused");
        expect(state.heldTurnSlots).toBe(0);
        await item.command({ variant: "resume" });
        expect((await item.result()).item.tag).toBe("closed");
      },
    );
  });
});
