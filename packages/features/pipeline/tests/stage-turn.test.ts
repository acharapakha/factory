import { afterEach, beforeEach, describe, expect, it } from "bun:test";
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

const turns = (item: Item) => item.inputs("pipeline.takeTurn.v1") as StageTurnRequest[];
const entries = (item: Item) =>
  (item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[]).flatMap((r) => r.enteredStage ?? []);

const revocation = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

const delivery = { stagePlans: { ship: SHIP } };

describe("stage turn", () => {
  beforeEach(async () => {
    lab = await Lab.legacy();
  });

  afterEach(() => lab.env.teardown());

  // Neither runtime selection nor the queue costs the review time. Each wait lasts longer than the review.
  it("a review gets its minute from the grant, even when the wait took longer", async () => {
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
      if (turns(item).length !== 1) expect.unreachable();
      await lab.env.sleep(90_000);
      if ((await item.runStarts()).length !== 1) expect.unreachable();
      if (turns(item).length !== 3) expect.unreachable();
      await item.sleep("1 minute");
      await item.until("review in progress", (s) => s.stage?.traversal.stageId === "review" && s.heldTurnSlots === 1);
      await lab.env.sleep(40_000);
      await item.until("owner asked", approvalPending);
      if (turns(item).length !== 4) expect.unreachable();
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      const [build, first, second, granted, ship] = turns(item);
      if (ship?.claimId !== "appr-1") expect.unreachable();
      if (!ship.traversalId.startsWith("trv_after_approval_")) expect.unreachable();
      expect([second, granted]).toStrictEqual([first, first]);
      expect(entries(item).map((e) => e.turnKind)).toStrictEqual(["agent", "agent", "delivery"]);
      expect<unknown>(entries(item).map((e) => e.traversalId)).toStrictEqual([
        build?.traversalId,
        first?.traversalId,
        ship?.traversalId,
      ]);
    });
  });

  for (const own of [true, false]) {
    it(own ? "a revoked release ends the wait without a grant" : "another release leaves the wait alone", async () => {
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
          expect(end).toMatchObject({ tag: "failed", reasonRef: "runtime_revoked" });
          if (asks !== 1) expect.unreachable();
          expect(await item.runStarts()).toStrictEqual([]);
        } else {
          if (end.tag !== "closed") expect.unreachable();
          if (item.inputs("releases.resolveRuntime.v1").length !== 1) expect.unreachable();
          if (asks !== 2) expect.unreachable();
        }
      });
    });
  }

  // A replacement before the grant must recover the claim. One after it must keep both the turn and the deadline.
  it("replacing the runtime keeps one claim and one minute for the review", async () => {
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
      expect(turns(item)[2]).toStrictEqual(turns(item)[1]);
      await lab.env.sleep(30_000);
      await item.signal("pipeline.runtimeRevoked.v1", {
        ...revocation,
        revocationId: "revo-2",
        affectedManifestRefs: ["rt-2"],
      });
      await item.until("review restarted", (s) => s.previousRuntime === "rt-3" && s.heldTurnSlots === 1);
      if (asks !== 3) expect.unreachable();
      await lab.env.sleep(40_000);
      await item.until("owner asked", approvalPending);
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
    });
  });

  it("after the first day a queued item asks once an hour", async () => {
    const fakes: Fakes = { "pipeline.takeTurn.v1": async () => "waiting" };
    await lab.item({ stagePlans: { build: stage(task("writer")) } }, fakes, async (item) => {
      await item.called("pipeline.takeTurn.v1");
      await item.sleep("2 days");
      const count = turns(item).length;
      await item.sleep("3 hours");
      if (turns(item).length - count !== 3) expect.unreachable();
      await item.command({ variant: "cancel" });
      if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
    });
  });

  // Model contention at the activity boundary. The first delivery must return before its next agent can start.
  it("a failed check gives the next delivery its turn while the correction waits", async () => {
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
        expect(turns(two)).toStrictEqual([]);
        await approve(one, "appr-1");
        await one.called("pipeline.takeTurn.v1", 3);
        if (!returned) expect.unreachable();
        expect(entries(one).map((e) => e.turnKind)).toStrictEqual(["agent", "delivery", "agent"]);
        await approve(two, "appr-1");
        if ((await two.result()).item.tag !== "closed") expect.unreachable();
        if ((await one.runStarts()).length !== 1) expect.unreachable();
        await one.command({ variant: "cancel" });
        if ((await one.result()).item.tag !== "cancelled") expect.unreachable();
      });
    });
  });

  it("a stage that ships and runs a task still needs its turn before the task", async () => {
    const ship = { ...SHIP, tasks: [task("writer", "held")] };
    await lab.item({ stagePlans: { ship } }, {}, async (item) => {
      await item.until("writer", (s) => s.heldTurnSlots === 1);
      if (turns(item).length !== 1) expect.unreachable();
      if (turns(item)[0]?.traversalId.startsWith("trv_after_approval_") !== false) expect.unreachable();
      await item.finishRun("writer");
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (turns(item).length !== 1) expect.unreachable();
    });
  });

  it("a later delivery can finish while the first card stays unanswered", async () => {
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
        if ((await two.result()).item.tag !== "closed") expect.unreachable();
        expect(turns(one)).toStrictEqual([]);
        expect(turns(two).map(({ claimId }) => claimId)).toStrictEqual(["appr-1"]);
        if ((await one.state()).approval?.state !== "pending") expect.unreachable();
      });
      await one.command({ variant: "cancel" });
      if ((await one.result()).item.tag !== "cancelled") expect.unreachable();
    });
  });

  it("a change waiting behind another delivery competes again after joining the new base", async () => {
    const winner = codeHost(["pending", "green"]);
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
        await one.until("waiting for CI", (s) => s.shipPhase === "awaiting_ci");
        await approve(two, "appr-2");
        await two.called("pipeline.takeTurn.v1");
        await two.sleep("2 minutes");
        if ((await one.result()).item.tag !== "closed") expect.unreachable();
        expect(two.inputs("effect.dispatch.v1")).toStrictEqual([]);
        const claims = turns(two);
        if (!(claims.length >= 4)) expect.unreachable();
        for (const claim of claims) expect<unknown>(claim).toStrictEqual({ ...claims[0], claimId: "appr-2" });
        eligible = "appr-2";
        await lab.env.sleep(31_000);
        await two.until("joined", (s) => approvalPending(s) && s.approval?.approvalId === "appr-2-next");
        expect(turns(two).length).toBe(claims.length + 1);
        expect(host.sent).toStrictEqual([]);
        await approve(two, "appr-2-next");
        await two.called("pipeline.takeTurn.v1", claims.length + 2);
        expect<unknown>(turns(two).at(-1)).toStrictEqual({ ...claims[0], claimId: "appr-2-next" });
        if (two.inputs("effect.dispatch.v1").length !== 1) expect.unreachable();
        eligible = "appr-2-next";
        if ((await two.result()).item.tag !== "closed") expect.unreachable();
        expect(host.sent).toStrictEqual(["op-key-2.2 push", "op-key-2.2 pr", "op-key-2.2 merge"]);
      });
    });
  });

  for (const cause of ["a withdrawal without a signal", "a revoked runtime"]) {
    it(`${cause} ends the turn wait and the next approval claims for itself`, async () => {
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
        expect(item.inputs("effect.dispatch.v1")).toStrictEqual([]);
        await approve(item, "appr-1-next");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (turns(item).at(-1)?.claimId !== "appr-1-next") expect.unreachable();
      });
    });
  }

  it("a withdrawal while the grant is on its way prevents dispatch", async () => {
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
      expect(item.inputs("effect.dispatch.v1")).toStrictEqual([]);
      await item.command({ variant: "cancel" });
      if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
    });
  });

  it("stopping an approved waiter holds its claim attempts until resume and cancel ends them", async () => {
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
      if (turns(item).length !== 1) expect.unreachable();
      await item.command({ variant: "resume" });
      await item.called("pipeline.takeTurn.v1", 2);
      await item.command({ variant: "cancel" });
      if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
      expect(item.inputs("effect.dispatch.v1")).toStrictEqual([]);
    });
  });

  // An outage in the claim activity cannot keep the owner from stopping and cancelling the item.
  it("a stop and cancel pass a claim that has not answered", async () => {
    const pending = Promise.withResolvers<"waiting">();
    const fakes: Fakes = { "pipeline.takeTurn.v1": () => pending.promise };
    await lab.item({ stagePlans: { build: stage(task("writer")) } }, fakes, async (item) => {
      await item.called("pipeline.takeTurn.v1");
      try {
        if ((await item.command({ variant: "stop" })).variant !== "applied") expect.unreachable();
        if ((await item.state()).item.tag !== "paused") expect.unreachable();
        if ((await item.command({ variant: "cancel" })).variant !== "applied") expect.unreachable();
        if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
        expect(await item.runStarts()).toStrictEqual([]);
      } finally {
        pending.resolve("waiting");
      }
    });
  });
});
