// A change whose target branch moved, from the first question to the end. In a process of its own for the
// reason that ship-stage.test.ts gives.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { ApprovalScope, BaseJoinRequest, ReleaseRevoked } from "@acharapakha/factory-contracts";
import { activityInfo, heartbeat } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/workflow";
import { approvalPending, approve, codeHost, restless, withdraw } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, revisionOf, shippedType } from "./harness.ts";

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

describe("a target branch that moved", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.legacy();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: reason });

  const onePass = (item: Item) => {
    for (const name of ["gate.planShip.v1", "effect.propose.v1", "approval.request.v1"] as const)
      assert.equal(item.inputs(name).length, 1, name);
  };

  // Why: before a send the last proof still holds. After a send only a verified push and PR allow another join.
  // Each number names the operation the broker must close. A dash means the join keeps the previous proof.
  for (const [again, name, approvals, proofs, merged] of [
    [null, "a move before merge earns one new approval and one merge", 2, [1], true],
    ["red", "a merge that waited for a broken target goes on once the target moved", 2, [1], true],
    ["gate", "a second move at the gate skips the obsolete approval", 2, [1, "-"], true],
    ["push", "a second move before the push ships under a third approval", 3, [1, "-"], true],
    ["pr", "a second refusal at the pull request update ends the item", 2, [1], false],
    ["merge", "a second move at merge ships under a third approval", 3, [1, 2], true],
    ["often", "a sixth move at merge ships under a seventh approval", 7, [1, 2, 3, 4, 5, 6], true],
    ["uncertain", "a push that could land late rules out another join", 2, [1], false],
  ] as const) {
    test(name, async () => {
      const { host, fakes } = restless(0, "broker");
      const dispatch = fakes["effect.dispatch.v1"];
      const plan = fakes["gate.planShip.v1"];
      const assess = fakes["gate.assess.v1"];
      const probe = fakes["effect.probe.v1"];
      assert.ok(dispatch && plan && assess && probe);
      let tried = false;
      let looks = again === "red" ? 2 : 0;
      const moved: Fakes = {
        ...fakes,
        "gate.planShip.v1": async (request) => {
          const next = await plan(request);
          const pr = next.proposal.steps.find((step) => step.stepId === "pr");
          if (pr && host.base > 1) pr.destination.effectClass = "update_pr";
          return next;
        },
        "gate.assess.v1": async (request) =>
          again === "gate" && host.base === 2
            ? { variant: "failed", assessmentRef: "assess-again", reasonCode: "head_moved" }
            : assess(request),
        "effect.dispatch.v1": async (request) => {
          const { operationId, stepId } = request;
          if (again === "uncertain" && host.base === 2 && stepId === "push" && !tried) {
            tried = true;
            return { operationId, stepId, receiptState: "uncertain", observationRefs: [] };
          }
          const at =
            host.base === 1 || (again === "often" && host.base <= 6)
              ? "merge"
              : host.base === 2 && (tried ? "push" : again);
          if (stepId !== at) return dispatch(request);
          if (looks-- > 0)
            return {
              operationId,
              stepId,
              receiptState: "proposed",
              recoveryRef: "ci_base_failed",
              observationRefs: [],
            };
          return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
        },
        "effect.probe.v1": async (request) =>
          tried ? { variant: "absent", authoritative: true, observedAt: AT, evidenceRef: "ev-none" } : probe(request),
      };
      await lab.item(given, moved, async (item) => {
        const ids = Array.from({ length: approvals }, (_, i) => `appr-1${"-next".repeat(i)}`);
        for (const id of ids) {
          await approve(item, id);
          if (again !== "red" || id !== ids[0]) continue;
          await item.until("waiting for the target", (s) => s.shipPhase === "awaiting_ci");
          await item.sleep("2 minutes");
        }
        if (merged) assert.equal((await item.result()).item.tag, "closed");
        else await endsWith(item, "base_moved_after_push");
        const prior = [undefined, ...ids.slice(0, -1)];
        if (again === "gate") prior.push("appr-1");
        assert.deepEqual(previous(item), prior);
        const joins = item.inputs("gate.joinBase.v1") as BaseJoinRequest[];
        const key = (n: number) => (n === 1 ? "1" : `1.${n}`);
        assert.deepEqual(
          joins.map(({ number, pushed }) => [number, pushed]),
          proofs.map((n, i) => [
            i + 1,
            n === "-" ? undefined : { operationId: `opn-${key(n)}`, approvalId: ids[n - 1] },
          ]),
        );
        const sent = proofs.flatMap((n) => (n === "-" ? [] : [`op-key-${key(n)} push`, `op-key-${key(n)} pr`]));
        if (again === "pr") sent.push("op-key-1.2 push");
        if (merged) for (const step of ["push", "pr", "merge"]) sent.push(`op-key-1.${proofs.length + 1} ${step}`);
        assert.deepEqual(host.sent, sent);
      });
    });
  }

  // Why: the owner's yes was for a commit that no longer fits. The joined one is another, so only a new yes ships it,
  // and the gate must hear of the last approval, or an earlier no would be forgotten.
  test("a change is joined with a target branch that moved, and ships after a new approval", async () => {
    const { host, fakes } = restless(1, "broker");
    await lab.item(given, fakes, async (item) => {
      await approve(item, "appr-1");
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
      // A late echo of the old yes is not a yes to the new commit.
      await item.resolveApproval("approved", { approvalId: "appr-1" });
      assert.equal((await item.state()).approval?.state, "pending");
      assert.deepEqual(host.sent, []);
      await item.resolveApproval("approved", { approvalId: "appr-1-next" });
      // Nor is one to the digest that the owner saw before.
      assert.equal((await item.state()).approval?.state, "pending");
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
      const asked = item.inputs("gate.assess.v1") as { previousApprovalId?: string }[];
      assert.deepEqual(
        asked.map(({ previousApprovalId }) => previousApprovalId),
        [undefined, "appr-1"],
      );
      const [first, second] = (item.inputs("approval.request.v1") as { approvalScope: ApprovalScope }[]).map(
        ({ approvalScope }) => approvalScope,
      );
      assert.ok(first && second);
      assert.equal(second.steps[0]?.artifactRevision, revisionOf("op-key-1.2"));
      assert.notEqual(first.steps[0]?.artifactRevision, second.steps[0]?.artifactRevision);
      for (const of of [
        (scope: ApprovalScope) => scope.scopeDigest,
        (scope: ApprovalScope) => scope.evidenceDigest,
        ...[0, 1, 2].map((step) => (scope: ApprovalScope) => scope.steps[step]?.stepScopeDigest),
      ])
        assert.notEqual(of(first), of(second));
    });
  });

  test("a target branch that moved before the owner is asked costs no question", async () => {
    const { host, fakes } = restless(1, "gate");
    await lab.item(given, fakes, async (item) => {
      await approve(item, "appr-1.2");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(host.sent.length, 3);
      assert.equal(item.inputs("approval.request.v1").length, 1);
    });
  });

  // Why: a branch moves with every other merge, and that is no fault of this change. A low limit would lose approved work.
  // Each join needs a new approval, so the limit of approvals must not end the item either.
  test("a change is joined and asked about as often as its target branch moves", async () => {
    const moves = 22;
    const { host, fakes } = restless(moves, "broker");
    await lab.item(given, fakes, async (item) => {
      for (let asked = 0; asked <= moves; asked += 1) await approve(item, `appr-1${"-next".repeat(asked)}`);
      assert.equal((await item.result()).item.tag, "closed");
      const joins = item.inputs("gate.joinBase.v1") as { number: number }[];
      assert.deepEqual(
        joins.map(({ number }) => number),
        Array.from({ length: moves }, (_, i) => i + 1),
      );
      const heads = (item.inputs("approval.request.v1") as { approvalScope: ApprovalScope }[]).map(
        ({ approvalScope }) => approvalScope.steps[0]?.artifactRevision,
      );
      assert.equal(new Set(heads).size, moves + 1);
      assert.deepEqual(
        host.sent,
        ["push", "pr", "merge"].map((step) => `op-key-1.${moves + 1} ${step}`),
      );
    });
  });

  // Why: all joins of a pass are in one history, and the server ends a run whose history is too long without a reason.
  test("a target branch that never rests ends the item after 25 joins", async () => {
    const { host, fakes } = restless(Number.POSITIVE_INFINITY, "gate");
    await lab.item(given, fakes, async (item) => {
      await endsWith(item, "head_moved");
      assert.equal(item.inputs("gate.joinBase.v1").length, 25);
      assert.deepEqual(host.sent, []);
    });
  });

  // Why: withdrawals must still end. Only a join that replaced what somebody was asked about may allow one more question.
  for (const [found, asked] of [
    ["gate", 20],
    ["broker", 21],
  ] as const)
    test(`a join found by the ${found} allows ${asked} approvals`, async () => {
      const { fakes } = restless(1, found);
      await lab.item(given, fakes, async (item) => {
        if (found === "broker") await approve(item, "appr-1");
        await withdraw(item, found === "broker" ? 2 : 1, asked);
        assert.equal((await item.result()).lastEscalation, "approvals_exhausted");
        assert.equal(item.inputs("approval.request.v1").length, asked);
      });
    });

  const previous = (item: Item) =>
    (item.inputs("gate.assess.v1") as { previousApprovalId?: string }[]).map((input) => input.previousApprovalId);

  // Why: a revoked runtime starts the stage again. What the owner said before a join must not be forgotten there, and
  // the numbers must go on, or two joins would share one.
  test("a runtime that is revoked after a join leaves neither the last approval nor the number behind", async () => {
    const { host, fakes } = restless(2, "broker");
    await lab.item(given, { ...fakes, ...ANOTHER_RUNTIME }, async (item) => {
      await approve(item, "appr-1");
      const joinedOnce = "appr-1-next";
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === joinedOnce);
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await approve(item, `${joinedOnce}-next`);
      await approve(item, `${joinedOnce}-next-next`);
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(previous(item), [undefined, "appr-1", joinedOnce, `${joinedOnce}-next`]);
      const joins = item.inputs("gate.joinBase.v1") as { number: number }[];
      assert.deepEqual(
        joins.map(({ number }) => number),
        [1, 2],
      );
      assert.equal(host.sent.length, 3);
    });
  });

  // Why: a pass that starts beside a join that isn't done plans the old commit and asks for another join. That one finds
  // nothing to do, because the first one was stored meanwhile, and the ticket would end.
  test("a runtime that is revoked during a join waits for it, and the next pass ships what it made", async () => {
    const working = Promise.withResolvers<void>();
    const { host, fakes } = restless(1, "gate", async () => {
      await working.promise;
      host.base = 2;
      return { variant: "joined", headRevision: "3".repeat(40), baseRevision: "2".repeat(40) };
    });
    await lab.item(given, { ...fakes, ...ANOTHER_RUNTIME }, async (item) => {
      await item.until("joining", (s) => s.shipPhase === "joining");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.sleep("2 seconds");
      const plans = item.inputs("gate.planShip.v1").length;
      working.resolve();
      assert.equal(plans, 1);
      await approve(item, "appr-1.2");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(item.inputs("gate.joinBase.v1").length, 1);
      assert.deepEqual(host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
    });
  });

  // Why: a join of a large repository takes minutes, and giving it up only starts it again. The owner of a killed one
  // waits until somebody notices. Both take real time, so they run side by side.
  test("a join longer than its heartbeat limit goes on, and one whose worker died is taken over", async () => {
    async function ships(tries: number, takes: number) {
      let attempt = 0;
      const dead = Promise.withResolvers<{ variant: "unmoved" }>();
      const joined = Promise.withResolvers<"joined">();
      const { host, fakes } = restless(1, "gate", async () => {
        attempt += 1;
        // A dead worker sends no heartbeat and never answers.
        if (attempt < tries) return dead.promise;
        assert.equal(activityInfo().heartbeatTimeoutMs, 30_000);
        // The ship gate's own tests hold it to this pace.
        const beats = setInterval(heartbeat, 10_000);
        await delay(takes);
        clearInterval(beats);
        joined.resolve("joined");
        host.base = 2;
        return { variant: "joined", headRevision: revisionOf("op-key-1.2"), baseRevision: "2".repeat(40) };
      });
      await lab.item(given, fakes, async (item) => {
        try {
          assert.equal(await Promise.race([joined.promise, delay(50_000, "still waiting", { ref: false })]), "joined");
          await approve(item, "appr-1.2");
          assert.equal((await item.result()).item.tag, "closed");
          assert.equal(attempt, tries);
          assert.equal(host.sent.length, 3);
        } finally {
          // The lab waits for every activity.
          dead.resolve({ variant: "unmoved" });
        }
      });
    }
    await Promise.all([ships(1, 40_000), ships(2, 0)]);
  });

  // Why: a join that failed by time can still be at work and store what it made. A new pass could then ship it unseen.
  test("a join that fails after its runtime was revoked ends the ticket and plans nothing", async () => {
    const working = Promise.withResolvers<void>();
    const { host, fakes } = restless(1, "gate", async () => {
      await working.promise;
      throw ApplicationFailure.nonRetryable("too long", "invalid_request");
    });
    await lab.item(given, fakes, async (item) => {
      await item.until("joining", (s) => s.shipPhase === "joining");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.sleep("2 seconds");
      working.resolve();
      await endsWith(item, "join_failed");
      assert.equal(item.inputs("gate.planShip.v1").length, 1);
      assert.deepEqual(host.sent, []);
    });
  });

  // Why: once something was pushed, another pass would send it again under another approval. A revoked runtime changes
  // nothing about what the owner approved, so the stage goes on to its end.
  test("a runtime that is revoked while the merge waits for its checks changes nothing", async () => {
    const { host, fakes } = codeHost(["pending", "pending", "green"]);
    await lab.item(given, fakes, async (item) => {
      await approve(item, "appr-1");
      const { ciWaitUntil } = await item.until("waiting", (s) => s.shipPhase === "awaiting_ci");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      const after = await item.state();
      assert.deepEqual([after.shipPhase, after.ciWaitUntil], ["awaiting_ci", ciWaitUntil]);
      assert.equal((await item.result()).item.tag, "closed");
      onePass(item);
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
    });
  });

  // Why: the old operation goes on under its runtime, but the join closes it. The next one must not start under that.
  test("a runtime that is revoked before a pushed change is joined is selected again for the next push", async () => {
    const working = Promise.withResolvers<void>();
    const { host, fakes } = restless(0, "broker", async () => {
      await working.promise;
      host.base = 2;
      return { variant: "joined", headRevision: revisionOf("op-key-1.2"), baseRevision: "2".repeat(40) };
    });
    const dispatch = fakes["effect.dispatch.v1"];
    assert.ok(dispatch);
    const moved: Fakes = {
      ...fakes,
      ...ANOTHER_RUNTIME,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId } = request;
        if (stepId !== "merge" || host.base > 1) return dispatch(request);
        return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
      },
    };
    await lab.item(given, moved, async (item) => {
      await approve(item, "appr-1");
      await item.until("joining", (s) => s.shipPhase === "joining");
      const selected = item.inputs("releases.resolveRuntime.v1").length;
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.sleep("2 seconds");
      assert.equal(item.inputs("releases.resolveRuntime.v1").length, selected);
      working.resolve();
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(item.inputs("releases.resolveRuntime.v1").length, selected + 1);
      assert.equal(item.inputs("gate.joinBase.v1").length, 1);
      assert.equal(host.sent.length, 5);
    });
  });

  test("a runtime that is revoked while a denied merge is looked into changes nothing", async () => {
    const looking = Promise.withResolvers<void>();
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch, "gate.assess.v1": assess } = fakes;
    assert.ok(dispatch && assess);
    let denied = false;
    const refusing: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        if (request.stepId !== "merge") return dispatch(request);
        denied = true;
        return { operationId: request.operationId, stepId: "merge", receiptState: "denied", observationRefs: [] };
      },
      "gate.assess.v1": async (request) => {
        if (!denied) return assess(request);
        await looking.promise;
        return { variant: "failed", assessmentRef: "assess-denied", reasonCode: "head_moved" };
      },
    };
    await lab.item(given, refusing, async (item) => {
      await approve(item, "appr-1");
      await item.until("looking", (s) => s.shipPhase === "reassessing");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      assert.equal((await item.state()).shipPhase, "reassessing");
      looking.resolve();
      await endsWith(item, "head_moved");
      onePass(item);
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr"]);
    });
  });

  // Why: the workflow doesn't know yet that this push left, so a revocation that took hold now would plan a second one.
  test("a runtime that is revoked while the first push is on its way changes nothing", async () => {
    const pushing = Promise.withResolvers<void>();
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    assert.ok(dispatch);
    const slow: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        await pushing.promise;
        return answer;
      },
    };
    await lab.item(given, slow, async (item) => {
      await approve(item, "appr-1");
      await item.called("effect.dispatch.v1");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.sleep("2 seconds");
      pushing.resolve();
      assert.equal((await item.result()).item.tag, "closed");
      onePass(item);
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
    });
  });

  // Why: the first push can wait too, while the code host can't be read. Nothing was sent, so the stage starts again.
  test("a runtime that is revoked while the first push waits for the code host asks again", async () => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    assert.ok(dispatch);
    let readable = false;
    const unread: Fakes = {
      ...fakes,
      ...ANOTHER_RUNTIME,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId } = request;
        return readable
          ? dispatch(request)
          : { operationId, stepId, receiptState: "proposed", recoveryRef: "host_unreadable", observationRefs: [] };
      },
    };
    await lab.item(given, unread, async (item) => {
      await approve(item, "appr-1");
      await item.until("waiting", (s) => s.shipPhase === "awaiting_ci");
      await item.signal("pipeline.runtimeRevoked.v1", revocation);
      await item.until("asked again", (s) => approvalPending(s) && s.approval?.approvalId === "appr-1-next");
      assert.equal((await item.state()).ciWaitUntil, null);
      readable = true;
      await approve(item, "appr-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.equal(host.sent.length, 3);
    });
  });

  // Why: main can go back to where it was. The first approval of that commit already has one that followed it.
  test("a target branch that goes back names the newest approval, not the one of the same commit", async () => {
    const { host, fakes } = restless(2, "broker", async () => {
      host.base = host.base === 1 ? 2 : 1;
      return { variant: "joined", headRevision: "3".repeat(40), baseRevision: "2".repeat(40) };
    });
    await lab.item(given, fakes, async (item) => {
      for (const approvalId of ["appr-1", "appr-1-next", "appr-1-next-next"]) await approve(item, approvalId);
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(previous(item), [undefined, "appr-1", "appr-1-next"]);
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-1 merge"]);
    });
  });

  // Why: Git can be at work for minutes. A stop in that time holds the ticket, also when the join gives a reason to end.
  for (const [name, clash] of [
    ["goes on", false],
    ["ends", true],
  ] as const) {
    test(`a ticket that is stopped during the join ${name} after the resume`, async () => {
      const working = Promise.withResolvers<void>();
      const { host, fakes } = restless(1, "gate", async () => {
        await working.promise;
        host.base = 2;
        return clash
          ? { variant: "refused", reason: "base_clash:src_a.ts" }
          : { variant: "joined", headRevision: "3".repeat(40), baseRevision: "2".repeat(40) };
      });
      await lab.item(given, fakes, async (item) => {
        await item.until("joining", (s) => s.shipPhase === "joining");
        await item.command({ variant: "pause" });
        working.resolve();
        await item.sleep("10 minutes");
        const { item: held, shipPhase } = await item.state();
        assert.deepEqual([held.tag, shipPhase], ["paused", "joining"]);
        assert.equal(item.inputs("gate.planShip.v1").length, 1);
        await item.command({ variant: "resume" });
        if (clash) return endsWith(item, "base_clash:src_a.ts");
        await approve(item, "appr-1.2");
        assert.equal((await item.result()).item.tag, "closed");
      });
    });
  }

  for (const [name, answer, reason] of [
    ["clashes", async () => ({ variant: "refused", reason: "base_clash:src_a.ts" }), "base_clash:src_a.ts"],
    ["fails for good", () => Promise.reject(ApplicationFailure.nonRetryable("no", "invalid_request")), "join_failed"],
  ] as const satisfies readonly (readonly [string, Fakes["gate.joinBase.v1"], string])[]) {
    test(`a join that ${name} ends it with that reason`, async () => {
      const { host, fakes } = restless(1, "broker", answer);
      await lab.item(given, fakes, async (item) => {
        await approve(item, "appr-1");
        await endsWith(item, reason);
        assert.deepEqual(host.sent, []);
      });
    });
  }
});
