import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { MainVerification } from "@acharapakha/factory-contracts";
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
  beforeAll(async () => {
    lab = await Lab.open();
  });

  afterAll(() => lab.env.teardown());

  for (const [name, answers, end, reason] of [
    ["green", [green], "closed", null],
    ["red without a known cause", [red], "closed", "main_red:unit"],
    ["single failure followed by green", [{ ...red, cause: "maybe_chance" }, green], "closed", null],
    ["failure before the merge", [{ ...red, cause: "broken_before" }], "closed", "main_red_before:unit"],
    ["late", [pending, { variant: "unavailable" }, green], "closed", null],
  ] as const) {
    it(`a ${name} result on the target branch decides delivery`, async () => {
      let polls = 0;
      await lab.item({ stagePlans }, { [verify]: async () => answers[polls++] ?? red }, async (item) => {
        await approve(item, "appr-1");
        const result = await item.result();
        expect([result.item.tag, result.lastEscalation]).toStrictEqual([end, reason]);
        expect(polls).toBe(answers.length);
        const [accepted] = item.inputs("gate.recordAccepted.v1");
        if (!(accepted && typeof accepted === "object" && "scope" in accepted)) expect.unreachable();
        expect(item.inputs(verify)).toStrictEqual(
          answers.map(() => Object.assign({ revisionRef: ACCEPTED.revisionRef }, accepted.scope)),
        );
        if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        if (item.inputs("pipeline.assessStage.v1").length !== 1) expect.unreachable();
        const delivered = item.inputs("pipeline.recordTransition.v1").find((r) => Object(r).toState === "delivered");
        expect(Object(delivered).reasonRef).toBe(reason ?? undefined);
      });
    });
  }

  it("even calls that all fail for good run out of time", async () => {
    await lab.item(
      { stagePlans },
      {
        [verify]: async () => {
          throw ApplicationFailure.nonRetryable("offline", "access_denied");
        },
      },
      async (item) => {
        await approve(item, "appr-1");
        const result = await item.result();
        if (result.item.tag !== "closed") expect.unreachable();
        if (result.lastEscalation !== "main_unverified") expect.unreachable();
        const polls = item.inputs(verify).length;
        if (!(polls > 60 && polls <= 121)) expect.unreachable();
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
          if ((await item.state()).item.tag !== "stopping") expect.unreachable();
          const result = await item.result();
          if (!(polls >= 2)) expect.unreachable();
          if (outcome !== causedHere) {
            if (result.item.tag !== "closed") expect.unreachable();
          } else {
            expect<unknown>(result.item.tag).toBe("cancelled");
            if (result.lastEscalation !== "cancelled_after_merge") expect.unreachable();
            expect(item.inputs("pipeline.recordTransition.v1").at(-1)).toMatchObject({
              toState: "cancelled",
              reasonRef: "cancelled_after_merge",
            });
          }
          if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        },
      );
    });
  }

  for (const answer of [green, causedHere]) {
    it(`a pause and revocation allow checks to finish as ${answer.variant} before resume`, async () => {
      let polls = 0;
      await lab.item(
        { stagePlans },
        { ...noRepair, [verify]: async (): Promise<MainVerification> => (polls++ === 0 ? pending : answer) },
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
          const state = await item.until(
            "checks finished",
            (s) => s.shipPhase === (answer.variant === "passed" ? "shipped" : "escalated"),
          );
          if (state.item.tag !== "paused") expect.unreachable();
          await item.command({ variant: "resume" });
          expect((await item.result()).item.tag).toBe(answer.variant === "passed" ? "closed" : "failed");
          if (polls !== 2) expect.unreachable();
          if (item.inputs("effect.dispatch.v1").length !== 3) expect.unreachable();
        },
      );
    });
  }
});
