// What the half-minute look reads from a real workflow. In a process of its own for the reason that ship-stage.test.ts gives.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { ITEM_STATE, type WaitingState, waitsOf } from "@acharapakha/factory-features/pipeline/activities";
import { approvalPending, codeHost } from "./code-host.ts";
import { Lab, shippedType } from "./harness.ts";

describe("a ticket that waits", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.open();
  });
  afterEach(() => lab.env.teardown());

  it("names its approval, its run or the direction it waits for, and nothing while it is held", async () => {
    const { entry, stagePlans } = shippedType("ticket-first");
    const { fakes } = codeHost(["green"]);
    await lab.item({ stagePlans, workDefinition: entry.definition }, fakes, async (item) => {
      await item.until("asked", approvalPending);
      const state = await item.query<WaitingState>(ITEM_STATE);
      const waits = { approvalId: "appr-1", stepIds: [], runIds: [], direction: false };
      expect(waitsOf(state)).toEqual(waits);
      const working = { ...state, approval: null };
      expect(waitsOf(working)).toBeNull();
      expect(waitsOf({ ...working, runs: { run: "implement-1" } })?.runIds).toEqual(["run"]);
      const brief = {
        ...working,
        nextStageId: "brief",
        awaitedEvidence: "brief",
        workDefinition: { typeId: "research" },
      };
      expect(waitsOf(brief)?.direction).toBe(true);
      expect(waitsOf({ ...brief, item: { tag: "paused" } })).toBeNull();
      expect(waitsOf({ ...state, stoppedRuns: ["run"] })).toBeNull();
      await item.command({ variant: "pause" });
      expect(waitsOf(await item.query<WaitingState>(ITEM_STATE))).toBeNull();
    });
  });
});
