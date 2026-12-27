import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { StageTurnRequest, TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { approvalPending, approve, codeHost } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { AT, DIGEST, type Item, Lab, PROJECT, resolved, SHIP, shippedType, stage, task } from "./harness.ts";

let lab: Lab;
before(async () => {
  lab = await Lab.open();
});
after(() => lab.env.teardown());

const turns = (item: Item) => item.inputs("pipeline.takeTurn.v1") as StageTurnRequest[];
const entries = (item: Item) =>
  (item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[]).flatMap((r) => r.enteredStage ?? []);

// Neither runtime selection nor the queue costs the review time. Each wait lasts longer than the review.
test("a review gets its minute from the grant, even when the wait took longer", async () => {
  const { entry, stagePlans } = shippedType("ticket-with-review");
  const review = { ...stage(task("review-1", "held")), timeLimitMs: 60_000 };
  let asks = 0;
  let selections = 0;
  const fakes: Fakes = {
    "pipeline.takeTurn.v1": async () => (++asks === 2 || asks === 3 ? "waiting" : "granted"),
    "releases.resolveRuntime.v1": async () =>
      ++selections === 2 || selections === 3
        ? { variant: "unavailable", reason: "no_eligible_runtime", evidenceRef: "ev-1" }
        : resolved("rt-1"),
  };
  await lab.item({ workDefinition: entry.definition, stagePlans: { ...stagePlans, review } }, fakes, async (item) => {
    await item.until("review waiting for a runtime", (s) => s.stage?.tag === "blocked_runtime");
    await item.sleep("1 minute");
    assert.equal(turns(item).length, 1);
    await lab.env.sleep(90_000);
    assert.equal((await item.runStarts()).length, 1);
    assert.equal(turns(item).length, 3);
    await item.sleep("1 minute");
    await item.until("review in progress", (s) => s.stage?.traversal.stageId === "review" && s.heldTurnSlots === 1);
    await lab.env.sleep(40_000);
    await item.until("owner asked", approvalPending);
    const [build, first, second, granted, ship] = turns(item);
    assert.deepEqual([second, granted], [first, first]);
    assert.deepEqual(
      entries(item).map((e) => e.turnKind),
      ["agent", "agent", "delivery"],
    );
    assert.deepEqual(
      entries(item).map((e) => e.traversalId),
      [build?.traversalId, first?.traversalId, ship?.traversalId],
    );
    await approve(item, "appr-1");
    assert.equal((await item.result()).item.tag, "closed");
  });
});

const revocation = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

for (const own of [true, false]) {
  test(own ? "a revoked release ends the wait without a grant" : "another release leaves the wait alone", async () => {
    let asks = 0;
    const fakes: Fakes = { "pipeline.takeTurn.v1": async () => (++asks === 1 ? "waiting" : "granted") };
    await lab.item({ stagePlans: { build: stage(task("writer")) } }, fakes, async (item) => {
      await item.called("pipeline.takeTurn.v1");
      await item.signal(
        "pipeline.runtimeRevoked.v1",
        own ? revocation : { ...revocation, affectedManifestRefs: ["rt-9"] },
      );
      const { item: end } = await item.result();
      if (own) {
        assert.partialDeepStrictEqual(end, { tag: "failed", reasonRef: "runtime_revoked" });
        assert.equal(asks, 1);
        assert.deepEqual(await item.runStarts(), []);
      } else {
        assert.equal(end.tag, "closed");
        assert.equal(item.inputs("releases.resolveRuntime.v1").length, 1);
        assert.equal(asks, 2);
      }
    });
  });
}

// A replacement before the grant must recover the claim. One after it must keep both the turn and the deadline.
test("replacing the runtime keeps one claim and one minute for the review", async () => {
  const { entry, stagePlans } = shippedType("ticket-with-review");
  const review = { ...stage(task("review-1", "held")), timeLimitMs: 60_000 };
  let asks = 0;
  let repairs = 0;
  const fakes: Fakes = {
    "pipeline.takeTurn.v1": async () => (++asks > 1 && repairs === 0 ? "waiting" : "granted"),
    "releases.resolveRuntime.v1": async ({ trigger }) => {
      if (trigger.variant === "runtime_revoked") repairs += 1;
      return resolved(`rt-${repairs + 1}`, repairs);
    },
  };
  await lab.item({ workDefinition: entry.definition, stagePlans: { ...stagePlans, review } }, fakes, async (item) => {
    await item.called("pipeline.takeTurn.v1", 2);
    await item.signal("pipeline.runtimeRevoked.v1", revocation);
    await item.until("review running", (s) => s.previousRuntime === "rt-2" && s.heldTurnSlots === 1);
    assert.deepEqual(turns(item)[2], turns(item)[1]);
    await lab.env.sleep(30_000);
    await item.signal("pipeline.runtimeRevoked.v1", {
      ...revocation,
      revocationId: "revo-2",
      affectedManifestRefs: ["rt-2"],
    });
    await item.until("review restarted", (s) => s.previousRuntime === "rt-3" && s.heldTurnSlots === 1);
    assert.equal(asks, 3);
    await lab.env.sleep(40_000);
    await item.until("owner asked", approvalPending);
    await approve(item, "appr-1");
    assert.equal((await item.result()).item.tag, "closed");
  });
});

test("after the first day a queued item asks once an hour", async () => {
  const fakes: Fakes = { "pipeline.takeTurn.v1": async () => "waiting" };
  await lab.item({ stagePlans: { build: stage(task("writer")) } }, fakes, async (item) => {
    await item.called("pipeline.takeTurn.v1");
    await item.sleep("2 days");
    const count = turns(item).length;
    await item.sleep("3 hours");
    assert.equal(turns(item).length - count, 3);
    await item.command({ variant: "cancel" });
    assert.equal((await item.result()).item.tag, "cancelled");
  });
});

// Model contention at the activity boundary. The first delivery must return before its next agent can start.
test("a failed check gives the next delivery its turn while the correction waits", async () => {
  const { entry, stagePlans } = shippedType("ticket-first");
  const ticket = { stagePlans, workDefinition: entry.definition };
  const { fakes } = codeHost(["red"]);
  let returned = false;
  const first: Fakes = {
    ...fakes,
    "gate.returnCi.v1": async () => {
      returned = true;
      return { variant: "returned", ref: "finding-1", number: 1 };
    },
    "pipeline.takeTurn.v1": async () => (returned ? "waiting" : "granted"),
  };
  await lab.item(ticket, first, async (one) => {
    await one.until("first approval", approvalPending);
    const second: Fakes = {
      "pipeline.takeTurn.v1": async () => (entries(one).length === 3 ? "granted" : "waiting"),
    };
    await lab.item({ stagePlans: { ship: SHIP } }, second, async (two) => {
      await two.called("pipeline.takeTurn.v1");
      await two.sleep("2 seconds");
      assert.deepEqual(two.inputs("gate.planShip.v1"), []);
      await approve(one, "appr-1");
      await one.called("pipeline.takeTurn.v1", 3);
      assert.ok(returned);
      assert.deepEqual(
        entries(one).map((e) => e.turnKind),
        ["agent", "delivery", "agent"],
      );
      await two.sleep("1 minute");
      await two.until("second approval", approvalPending);
      assert.equal((await one.runStarts()).length, 1);
      await one.command({ variant: "cancel" });
      assert.equal((await one.result()).item.tag, "cancelled");
      await approve(two, "appr-1");
      assert.equal((await two.result()).item.tag, "closed");
    });
  });
});

// An outage in the claim activity cannot keep the owner from stopping and cancelling the item.
test("a stop and cancel pass a claim that has not answered", async () => {
  const pending = Promise.withResolvers<"waiting">();
  const fakes: Fakes = { "pipeline.takeTurn.v1": () => pending.promise };
  await lab.item({ stagePlans: { build: stage(task("writer")) } }, fakes, async (item) => {
    await item.called("pipeline.takeTurn.v1");
    try {
      assert.equal((await item.command({ variant: "stop" })).variant, "applied");
      assert.equal((await item.state()).item.tag, "paused");
      assert.equal((await item.command({ variant: "cancel" })).variant, "applied");
      assert.equal((await item.result()).item.tag, "cancelled");
      assert.deepEqual(await item.runStarts(), []);
    } finally {
      pending.resolve("waiting");
    }
  });
});
