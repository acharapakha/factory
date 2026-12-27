import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { AutomaticReturn, AutomaticReturnRequest, StepDispatchRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, codeHost, restless, sendBack } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { Lab, shippedType } from "./harness.ts";

describe("a merge denied for a failed check", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const ticket = { stagePlans, workDefinition: entry.definition };
  const returned = { variant: "returned", ref: "finding-1", number: 1 } as const;

  // Why: a lost answer can hide a committed finding. Both attempts must name the same denied merge.
  test("a retry recovers one return, followed by a fresh review and approval", async () => {
    const reviewed = shippedType("ticket-with-review");
    const { host, fakes } = codeHost(["pending", "red", "green"]);
    let calls = 0;
    const retry: Fakes = {
      ...fakes,
      "gate.returnCi.v1": async () => {
        if (++calls === 1) throw new Error("lost answer");
        host.head++;
        return returned;
      },
    };
    await lab.item(
      { stagePlans: reviewed.stagePlans, workDefinition: reviewed.entry.definition },
      retry,
      async (item) => {
        await approve(item, "appr-1");
        await item.called("effect.dispatch.v1", 3);
        await item.sleep("2 minutes");
        await approve(item, "appr-1-next");
        const result = await item.result();
        assert.equal(result.item.tag, "closed");
        assert.deepEqual(result.edgeCounters, { impl_passed: 2, review_passed: 2, ship_sent_back: 1, ship_passed: 1 });
        assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
        const [first, second] = item.inputs("gate.returnCi.v1") as AutomaticReturnRequest[];
        const denied = item.inputs("effect.dispatch.v1")[3] as StepDispatchRequest;
        assert.deepEqual(first, second);
        assert.partialDeepStrictEqual(first, {
          ...denied.scope,
          stageId: "ship",
          approvalId: "appr-1",
          operationId: denied.operationId,
          dispatchAttemptId: denied.dispatchAttemptId,
        });
        const history = await lab.env.client.workflow.getHandle(`wi/${item.itemId}`).fetchHistory();
        const scheduled = history.events
          ?.map((e) => e.activityTaskScheduledEventAttributes)
          .find((a) => a?.activityType?.name === "gate.returnCi.v1");
        assert.equal(Number(scheduled?.startToCloseTimeout?.seconds), 90);
        assert.equal(Number(scheduled?.scheduleToCloseTimeout?.seconds), 300);
        assert.equal(scheduled?.retryPolicy?.maximumAttempts, 2);
      },
    );
  });

  // Why: the cap's fallback edge rejects an owner's no. A failed check is never an owner's rejection.
  test("an owner can send the correction back and the next failure spends no third return", async () => {
    const back = restless(0, "gate");
    back.host.checks = ["red"];
    const fakes: Fakes = {
      ...back.fakes,
      "gate.returnCi.v1": async () => {
        back.host.head++;
        return returned;
      },
    };
    await lab.item({ ...ticket, historySoftLimit: 1 }, fakes, async (item) => {
      await item.called("approval.request.v1");
      await approve(item, "appr-1");
      await item.called("approval.request.v1", 2);
      await sendBack(item, back, "appr-1-next", 0);
      await item.called("approval.request.v1", 3);
      await approve(item, "appr-1-next-next");
      const { item: end, edgeCounters, continuedRuns } = await item.result();
      assert.ok(continuedRuns > 0);
      assert.partialDeepStrictEqual(end, { tag: "failed", reasonRef: "ci_returns_exhausted" });
      assert.deepEqual(edgeCounters, { impl_passed: 3, ship_sent_back: 2, ship_ci_failed: 1 });
      assert.equal(item.inputs("gate.returnCi.v1").length, 1);
    });
  });

  for (const found of ["gate", "broker", "merge"] as const) {
    test(`a move found by the ${found} after a return starts no join`, async () => {
      const back = restless(0, found === "merge" ? "broker" : found);
      back.host.checks = ["red"];
      const dispatch = back.fakes["effect.dispatch.v1"];
      assert.ok(dispatch);
      const fakes: Fakes = {
        ...back.fakes,
        "effect.dispatch.v1": async (request) => {
          const { stepId, operationId } = request;
          if (found === "merge" && back.host.head === 2 && stepId === "merge")
            return { stepId, operationId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
          return dispatch(request);
        },
        "gate.returnCi.v1": async () => {
          back.host.head++;
          if (found !== "merge") back.main.moves = 1;
          return returned;
        },
      };
      await lab.item({ ...ticket, historySoftLimit: 1 }, fakes, async (item) => {
        await item.called("approval.request.v1");
        await approve(item, "appr-1");
        if (found !== "gate") {
          await item.called("approval.request.v1", 2);
          await approve(item, "appr-1-next");
        }
        assert.partialDeepStrictEqual((await item.result()).item, {
          tag: "failed",
          reasonRef: "base_moved_after_push",
        });
        assert.deepEqual(item.inputs("gate.joinBase.v1"), []);
      });
    });
  }

  for (const command of ["pause", "cancel"] as const) {
    test(`a ${command} during the return holds back the next writer`, async () => {
      const { host, fakes } = codeHost(["red", "green"]);
      const gate = Promise.withResolvers<AutomaticReturn>();
      await lab.item(ticket, { ...fakes, "gate.returnCi.v1": () => gate.promise }, async (item) => {
        await approve(item, "appr-1");
        await item.called("gate.returnCi.v1");
        await item.command({ variant: command });
        host.head++;
        gate.resolve(returned);
        if (command === "pause") {
          await item.sleep("2 seconds");
          assert.equal((await item.state()).item.tag, "paused");
          assert.equal((await item.runStarts()).length, 1);
          await item.command({ variant: "resume" });
          await approve(item, "appr-1-next");
          assert.equal((await item.result()).item.tag, "closed");
        } else {
          assert.equal((await item.result()).item.tag, "cancelled");
          assert.equal((await item.runStarts()).length, 1);
        }
      });
    });
  }

  // The broker can recover a lost denial after the original wait has run out.
  test("a late dispatch answer gets no new time for a return", async () => {
    const { fakes } = codeHost(["pending", "red"]);
    const dispatch = fakes["effect.dispatch.v1"];
    assert.ok(dispatch);
    let lost = false;
    const delayed: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        if (!lost && answer.receiptState === "denied") {
          lost = true;
          throw ApplicationFailure.create({ type: "lost_answer", nextRetryDelay: "3h" });
        }
        return answer;
      },
      "gate.returnCi.v1": async () => ({ variant: "exhausted" }),
    };
    await lab.item(ticket, delayed, async (item) => {
      await approve(item, "appr-1");
      assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: "ci_wait_exhausted" });
      assert.deepEqual(item.inputs("gate.returnCi.v1"), []);
    });
  });

  for (const [reason, reply] of [
    ["ci_returns_exhausted", { variant: "exhausted" }],
    ["ci_wait_exhausted", { variant: "ineligible", reason: "ci_wait_exhausted" }],
    ["ci_return_unconfirmed", null],
  ] as const) {
    test(`${reason} starts no run and only an unanswered call escalates`, async () => {
      const { fakes } = codeHost(["red"]);
      const ask = async () => {
        if (!reply) throw new Error("no answer");
        return reply;
      };
      await lab.item(ticket, { ...fakes, "gate.returnCi.v1": ask }, async (item) => {
        await approve(item, "appr-1");
        const { item: end, edgeCounters } = await item.result();
        assert.partialDeepStrictEqual(end, { tag: "failed", reasonRef: reason });
        assert.equal(edgeCounters[reply ? "ship_ci_failed" : "ship_escalate"], 1);
        assert.equal((await item.runStarts()).length, 1);
        assert.equal(item.inputs("gate.returnCi.v1").length, reply ? 1 : 2);
      });
    });
  }
});
