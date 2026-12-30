import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve } from "./code-host.ts";
import { ACCEPTED, AT, DIGEST, Lab, PROJECT, SHIP } from "./harness.ts";

let lab: Lab;

const stagePlans = { ship: SHIP };
const verify = "gate.verifyMain.v1";
const green = { variant: "passed" } as const;
const red = { variant: "failed", check: "unit" } as const;
const pending = { variant: "pending" } as const;
const causedHere = { ...red, cause: "caused_here" } as const;
const refused = { variant: "refused", reason: "ineligible" } as const;
const noRepair = { "intake.startRepair.v1": async () => refused };

describe("main verification", () => {
  beforeEach(async () => {
    lab = await Lab.open();
  });

  afterEach(() => lab.env.teardown());

  for (const [name, answers, end, reason] of [
    ["green", [green], "closed", null],
    ["red without a known cause", [red, green], "closed", "main_red:unit"],
    ["single failure followed by green", [{ ...red, cause: "maybe_chance" }, green], "closed", null],
    ["failure before the merge", [{ ...red, cause: "broken_before" }, green], "closed", "main_red_before:unit"],
    ["late", [pending, { variant: "unavailable" }, green], "closed", null],
  ] as const) {
    it(`a ${name} result on the target branch decides delivery`, async () => {
      let polls = 0;
      await lab.item({ stagePlans }, { [verify]: async () => answers[polls++] ?? red }, async (item) => {
        await approve(item, "appr-1");
        const result = await item.result();
        expect([result.item.tag, result.lastEscalation]).toStrictEqual([end, null]);
        expect(polls).toBe(answers.length);
        expect(item.inputs("gate.recordAccepted.v1")).toHaveLength(1);
        const [accepted] = item.inputs("gate.recordAccepted.v1");
        if (!(accepted && typeof accepted === "object" && "scope" in accepted)) expect.unreachable();
        expect(item.inputs(verify)).toStrictEqual(
          answers.map(() => Object.assign({ revisionRef: ACCEPTED.revisionRef }, accepted.scope)),
        );
        if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        if (item.inputs("pipeline.assessStage.v1").length !== 1) expect.unreachable();
        const delivered = item.inputs("pipeline.recordTransition.v1").find((r) => Object(r).toState === "delivered");
        expect(Object(delivered).reasonRef).toBeUndefined();
        const retries = item.inputs("pipeline.recordTransition.v1").map((r) => Object(r).roundRetry?.reason);
        if (reason) expect(retries).toContain(reason);
        if (name === "late") expect(retries).not.toContain("main_unverified");
      });
    });
  }

  it("an unreadable target stays open across runs until green", async () => {
    let offline = true;
    await lab.item(
      { stagePlans, historySoftLimit: 1 },
      {
        [verify]: async () => {
          if (!offline) return green;
          throw ApplicationFailure.nonRetryable("offline", "access_denied");
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        await item.called(verify);
        await item.sleep("3 hours");
        expect((await item.state()).roundRetry?.reason).toBe("main_unverified");
        offline = false;
        const result = await item.result();
        if (result.item.tag !== "closed") expect.unreachable();
        expect(result.continuedRuns).toBeGreaterThan(1);
        if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
      },
    );
  });

  for (const outcome of [green, causedHere, pending]) {
    it(`a cancel waits for a merge whose checks are ${outcome.variant}`, async () => {
      let polls = 0;
      await lab.item(
        { stagePlans },
        { ...noRepair, [verify]: async () => (polls++ === 0 ? pending : outcome) },
        async (item) => {
          await approve(item, "appr-1");
          await item.called(verify);
          await item.command({ variant: "cancel" });
          const result = await item.result();
          expect(result.item.tag).toBe(outcome === green ? "closed" : "cancelled");
          if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        },
      );
    });
  }

  for (const answer of [green, causedHere]) {
    it(`a pause holds verification until resume after ${answer.variant}`, async () => {
      let polls = 0;
      await lab.item(
        { stagePlans },
        { ...noRepair, [verify]: async () => [pending, answer][polls++] ?? green },
        async (item) => {
          await approve(item, "appr-1");
          await item.called(verify);
          await item.command({ variant: "pause" });
          await item.signal("pipeline.runtimeRevoked.v1", {
            revocationId: "revoked",
            componentDigest: DIGEST,
            scope: { projectId: PROJECT },
            effectiveAt: AT,
            affectedManifestRefs: ["rt-1"],
          });
          await item.sleep("2 minutes");
          const state = await item.state();
          if (state.item.tag !== "paused") expect.unreachable();
          await item.command({ variant: "resume" });
          expect((await item.result()).item.tag).toBe("closed");
          expect(polls).toBe(answer === green ? 2 : 3);
          if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        },
      );
    });
  }
});
