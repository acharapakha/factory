import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import type { StageTurnRequest, TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { approvalPending, approve, codeHost, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import {
  ANOTHER_RUNTIME,
  AT,
  DIGEST,
  type Item,
  Lab,
  PROJECT,
  resolved,
  SHIP,
  shippedType,
  stage,
  task,
} from "./harness.ts";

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
    assert.equal(turns(item).length, 4);
    await approve(item, "appr-1");
    assert.equal((await item.result()).item.tag, "closed");
    const [build, first, second, granted, ship] = turns(item);
    assert.equal(ship?.claimId, "appr-1");
    assert.ok(ship.traversalId.startsWith("trv_after_approval_"));
    assert.deepEqual([second, granted], [first, first]);
    assert.deepEqual(
      entries(item).map((e) => e.turnKind),
      ["agent", "agent", "delivery"],
    );
    assert.deepEqual(
      entries(item).map((e) => e.traversalId),
      [build?.traversalId, first?.traversalId, ship?.traversalId],
    );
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
      await two.until("second approval", approvalPending);
      assert.deepEqual(turns(two), []);
      await approve(one, "appr-1");
      await one.called("pipeline.takeTurn.v1", 3);
      assert.ok(returned);
      assert.deepEqual(
        entries(one).map((e) => e.turnKind),
        ["agent", "delivery", "agent"],
      );
      await approve(two, "appr-1");
      assert.equal((await two.result()).item.tag, "closed");
      assert.equal((await one.runStarts()).length, 1);
      await one.command({ variant: "cancel" });
      assert.equal((await one.result()).item.tag, "cancelled");
    });
  });
});

// Recorded with the early claim workflow. Only the worker identity was replaced.
test("a delivery that waited for its turn before planning replays through a join and CI", async () => {
  const history = readFileSync(new URL("./early-delivery.history", import.meta.url), "utf8");
  await lab.replay(JSON.parse(history));
});

const delivery = { stagePlans: { ship: SHIP } };

test("a stage that ships and runs a task still needs its turn before the task", async () => {
  const ship = { ...SHIP, tasks: [task("writer", "held")] };
  await lab.item({ stagePlans: { ship } }, {}, async (item) => {
    await item.until("writer", (s) => s.heldTurnSlots === 1);
    assert.equal(turns(item).length, 1);
    assert.equal(turns(item)[0]?.traversalId.startsWith("trv_after_approval_"), false);
    await item.finishRun("writer");
    await approve(item, "appr-1");
    assert.equal((await item.result()).item.tag, "closed");
    assert.equal(turns(item).length, 1);
  });
});

test("a later delivery can finish while the first card stays unanswered", async () => {
  // The only delivery turn, as storage keeps it: whoever asks first holds it.
  let holder = "";
  const only = (item: string): Fakes => ({
    "pipeline.takeTurn.v1": async () => {
      holder ||= item;
      return holder === item ? "granted" : "waiting";
    },
  });
  await lab.item(delivery, only("one"), async (one) => {
    await one.until("first approval", approvalPending);
    await lab.item(delivery, only("two"), async (two) => {
      await approve(two, "appr-1");
      assert.equal((await two.result()).item.tag, "closed");
      assert.deepEqual(turns(one), []);
      assert.deepEqual(
        turns(two).map(({ claimId }) => claimId),
        ["appr-1"],
      );
      assert.equal((await one.state()).approval?.state, "pending");
    });
    await one.command({ variant: "cancel" });
    assert.equal((await one.result()).item.tag, "cancelled");
  });
});

// Why: the new approval must claim the turn both for a prompt answer and after the hold expires.
test("one delivery merges after one join while the other waits and later asks again", async () => {
  const winner = restless(1, "broker");
  winner.host.checks.unshift("pending");
  await lab.item(delivery, winner.fakes, async (one) => {
    const { host, fakes } = restless(1, "broker");
    host.head = 2;
    let eligible = "";
    const queue: Fakes = {
      ...fakes,
      "pipeline.takeTurn.v1": async ({ claimId }) => (claimId === eligible ? "granted" : "waiting"),
    };
    await lab.item(delivery, queue, async (two) => {
      await two.until("second approval", approvalPending);
      await approve(one, "appr-1");
      await one.until("new approval", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
      await approve(two, "appr-2");
      await two.called("pipeline.takeTurn.v1");
      await two.sleep("2 minutes");
      assert.deepEqual(winner.host.sent, []);
      await approve(one, "appr-1-next");
      await one.until("waiting for CI", (s) => s.shipPhase === "awaiting_ci");
      assert.equal((await one.result()).item.tag, "closed");
      assert.equal(one.inputs("gate.joinBase.v1").length, 1);
      assert.deepEqual(
        turns(one).map(({ claimId }) => claimId),
        ["appr-1", "appr-1-next"],
      );
      assert.deepEqual(winner.host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
      assert.deepEqual(two.inputs("effect.dispatch.v1"), []);
      const claims = turns(two);
      assert.ok(claims.length >= 4);
      for (const claim of claims) assert.deepEqual(claim, { ...claims[0], claimId: "appr-2" });
      eligible = "appr-2";
      await lab.env.sleep(31_000);
      await two.until("joined", (s) => approvalPending(s) && s.approval?.approvalId === "appr-2-next");
      assert.equal(turns(two).length, claims.length + 1);
      assert.deepEqual(host.sent, []);
      await lab.env.sleep(16 * 60_000);
      await approve(two, "appr-2-next");
      await two.called("pipeline.takeTurn.v1", claims.length + 2);
      assert.deepEqual(turns(two).at(-1), { ...claims[0], claimId: "appr-2-next" });
      assert.equal(two.inputs("effect.dispatch.v1").length, 1);
      eligible = "appr-2-next";
      assert.equal((await two.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["op-key-2.2 push", "op-key-2.2 pr", "op-key-2.2 merge"]);
    });
  });
});

for (const cause of ["a withdrawal without a signal", "a revoked runtime"]) {
  test(`${cause} ends the turn wait and the next approval claims for itself`, async () => {
    const queue: Fakes = {
      ...ANOTHER_RUNTIME,
      "pipeline.takeTurn.v1": async ({ claimId }) => (claimId === "appr-1-next" ? "granted" : "waiting"),
    };
    await lab.item(delivery, queue, async (item) => {
      await approve(item, "appr-1");
      await item.called("pipeline.takeTurn.v1");
      if (cause === "a revoked runtime") await item.signal("pipeline.runtimeRevoked.v1", revocation);
      else {
        item.storeAnswer("voided", { voidCause: "revoked" });
        await item.sleep("1 minute");
      }
      await item.until("new card", (s) => s.approval?.approvalId === "appr-1-next");
      assert.deepEqual(item.inputs("effect.dispatch.v1"), []);
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(turns(item).at(-1)?.claimId, "appr-1-next");
    });
  });
}

test("a withdrawal while the grant is on its way prevents dispatch", async () => {
  const grant = Promise.withResolvers<"granted">();
  await lab.item(delivery, { "pipeline.takeTurn.v1": () => grant.promise }, async (item) => {
    try {
      await approve(item, "appr-1");
      await item.called("pipeline.takeTurn.v1");
      item.storeAnswer("voided", { voidCause: "revoked" });
    } finally {
      grant.resolve("granted");
    }
    await item.until("new card", (s) => s.approval?.approvalId === "appr-1-next");
    assert.deepEqual(item.inputs("effect.dispatch.v1"), []);
    await item.command({ variant: "cancel" });
    assert.equal((await item.result()).item.tag, "cancelled");
  });
});

test("stopping an approved waiter holds its claim attempts until resume and cancel ends them", async () => {
  // A program can answer before the request returns. The desk sends the same signal for either approver.
  const opened = Promise.withResolvers<void>();
  const queue: Fakes = {
    "pipeline.takeTurn.v1": async () => "waiting",
    "approval.request.v1": async () => {
      await opened.promise;
      return { approvalId: "appr-1", scopeDigest: DIGEST, state: "pending" };
    },
  };
  await lab.item(delivery, queue, async (item) => {
    await item.called("approval.request.v1");
    await item.resolveApproval("approved");
    opened.resolve();
    await item.called("pipeline.takeTurn.v1");
    await item.command({ variant: "stop" });
    await item.sleep("2 minutes");
    assert.equal(turns(item).length, 1);
    await item.command({ variant: "resume" });
    await item.called("pipeline.takeTurn.v1", 2);
    await item.command({ variant: "cancel" });
    assert.equal((await item.result()).item.tag, "cancelled");
    assert.deepEqual(item.inputs("effect.dispatch.v1"), []);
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
