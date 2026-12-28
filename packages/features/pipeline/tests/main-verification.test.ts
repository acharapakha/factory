import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { MainVerification } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve } from "./code-host.ts";
import { ACCEPTED, AT, DIGEST, Lab, PROJECT, SHIP } from "./harness.ts";

let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const stagePlans = { ship: SHIP };
const verify = "gate.verifyMain.v1";
const green = { variant: "passed" } as const;
const red = { variant: "failed", check: "unit" } as const;
const pending = { variant: "pending" } as const;
const causedHere = { ...red, cause: "caused_here" } as const;
const refused = { variant: "refused", reason: "ineligible" } as const;
const noRepair = { "intake.startRepair.v1": async () => refused };

for (const [name, answers, end, reason] of [
  ["green", [green], "closed", null],
  ["red without a known cause", [red], "closed", "main_red:unit"],
  ["single failure followed by green", [{ ...red, cause: "maybe_chance" }, green], "closed", null],
  ["failure before the merge", [{ ...red, cause: "broken_before" }], "closed", "main_red_before:unit"],
  ["late", [pending, { variant: "unavailable" }, green], "closed", null],
] as const) {
  test(`a ${name} result on the target branch decides delivery`, async () => {
    let polls = 0;
    await lab.item({ stagePlans }, { [verify]: async () => answers[polls++] ?? red }, async (item) => {
      await approve(item, "appr-1");
      const result = await item.result();
      assert.deepEqual([result.item.tag, result.lastEscalation], [end, reason]);
      assert.equal(polls, answers.length);
      const [accepted] = item.inputs("gate.recordAccepted.v1");
      assert.ok(accepted && typeof accepted === "object" && "scope" in accepted);
      assert.deepEqual(
        item.inputs(verify),
        answers.map(() => Object.assign({ revisionRef: ACCEPTED.revisionRef }, accepted.scope)),
      );
      assert.equal(item.inputs("effect.dispatch.v1").length, 3);
      assert.equal(item.inputs("pipeline.assessStage.v1").length, 1);
      const delivered = item.inputs("pipeline.recordTransition.v1").find((r) => Object(r).toState === "delivered");
      assert.equal(Object(delivered).reasonRef, reason ?? undefined);
    });
  });
}

test("even calls that all fail for good run out of time", async () => {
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
      assert.equal(result.item.tag, "closed");
      assert.equal(result.lastEscalation, "main_unverified");
      const polls = item.inputs(verify).length;
      assert.ok(polls > 60 && polls <= 121);
      assert.equal(item.inputs("effect.dispatch.v1").length, 3);
    },
  );
});

for (const outcome of [green, causedHere, pending]) {
  test(`a cancel waits for a merge whose checks are ${outcome.variant}`, async () => {
    let polls = 0;
    await lab.item(
      { stagePlans },
      { ...noRepair, [verify]: async () => (polls++ === 0 ? pending : outcome) },
      async (item) => {
        await approve(item, "appr-1");
        await item.called(verify);
        await item.command({ variant: "cancel" });
        assert.equal((await item.state()).item.tag, "stopping");
        const result = await item.result();
        assert.ok(polls >= 2);
        if (outcome !== causedHere) assert.equal(result.item.tag, "closed");
        else {
          assert.equal(result.item.tag, "cancelled");
          assert.equal(result.lastEscalation, "cancelled_after_merge");
          assert.partialDeepStrictEqual(item.inputs("pipeline.recordTransition.v1").at(-1), {
            toState: "cancelled",
            reasonRef: "cancelled_after_merge",
          });
        }
        assert.equal(item.inputs("effect.dispatch.v1").length, 3);
      },
    );
  });
}

for (const answer of [green, causedHere]) {
  test(`a pause and revocation allow checks to finish as ${answer.variant} before resume`, async () => {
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
        assert.equal(state.item.tag, "paused");
        await item.command({ variant: "resume" });
        assert.equal((await item.result()).item.tag, answer.variant === "passed" ? "closed" : "failed");
        assert.equal(polls, 2);
        assert.equal(item.inputs("effect.dispatch.v1").length, 3);
      },
    );
  });
}
