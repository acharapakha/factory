import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import type { AutomaticReturn, AutomaticReturnRequest, StepDispatchRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, codeHost, restless, sendBack, withdraw } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, cappedTicket, DIGEST, Lab, PROJECT, shippedType } from "./harness.ts";

describe("a merge denied for a failed check", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.legacy();
  });
  afterEach(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const ticket = { stagePlans, workDefinition: entry.definition };
  const returned = { variant: "returned", ref: "finding-1", number: 1 } as const;

  // Why: a lost answer can hide a committed finding. Both attempts must name the same denied merge.
  it("a retry recovers one return, followed by a fresh review and approval", async () => {
    const reviewed = shippedType("ticket-with-review");
    const { host, fakes } = codeHost(["pending", "red", "green"]);
    let calls = 0;
    const dispatch = fakes["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
    const retry: Fakes = {
      ...fakes,
      // A rerun waits under the first approval.
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        return answer.receiptState === "proposed" ? { ...answer, recoveryRef: "ci_failed:test" } : answer;
      },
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
        await lab.replayWithCurrent(item);
        await item.sleep("2 minutes");
        await approve(item, "appr-1-next");
        const result = await item.result();
        if (result.item.tag !== "closed") expect.unreachable();
        expect(result.edgeCounters).toStrictEqual({
          impl_passed: 2,
          review_passed: 2,
          ship_sent_back: 1,
          ship_passed: 1,
        });
        expect(host.sent).toStrictEqual([
          "op-key-1 push",
          "op-key-1 pr",
          "op-key-2 push",
          "op-key-2 pr",
          "op-key-2 merge",
        ]);
        const [first, second] = item.inputs("gate.returnCi.v1") as AutomaticReturnRequest[];
        const denied = item.inputs("effect.dispatch.v1")[3] as StepDispatchRequest;
        expect(first).toStrictEqual(second);
        expect(first).toMatchObject({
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
        expect(Number(scheduled?.startToCloseTimeout?.seconds)).toBe(90);
        expect(Number(scheduled?.scheduleToCloseTimeout?.seconds)).toBe(300);
        if (scheduled?.retryPolicy?.maximumAttempts !== 2) expect.unreachable();
      },
    );
  });

  // Why: storage takes a finding back only while the item waits for CI, and a hold isn't that wait. A check that failed for
  // good during a hold would end the ticket, although the agent can repair it.
  it("a check that fails for good during a hold sends the change back", async () => {
    const { host, fakes } = codeHost(["pending", "green"]);
    const { "effect.dispatch.v1": dispatch } = fakes;
    if (!dispatch) expect.unreachable();
    let stored = (): object => ({});
    let asked = 0;
    const holding: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId } = request;
        if (stepId !== "merge" || host.checks.length !== 1 || asked === 2) return dispatch(request);
        const receiptState = asked++ === 0 ? "proposed" : "denied";
        const recoveryRef = receiptState === "proposed" ? "approval_held" : "ci_failed:test";
        return { operationId, stepId, receiptState, recoveryRef, observationRefs: [] };
      },
      "gate.returnCi.v1": async () => {
        if (!("ciWaitUntil" in stored())) return { variant: "ineligible", reason: "ci_wait_exhausted" };
        host.head++;
        return returned;
      },
    };
    await lab.item(ticket, holding, async (item) => {
      stored = () => Object(item.inputs("pipeline.recordTransition.v1").at(-1));
      await approve(item, "appr-1");
      await item.called("effect.dispatch.v1", 3);
      await item.sleep("3 hours");
      await approve(item, "appr-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      if (item.inputs("gate.returnCi.v1").length !== 1) expect.unreachable();
    });
  });

  // Why: the cap's fallback edge rejects an owner's no. A failed check is never an owner's rejection.
  it("an owner can send the correction back and the next failure spends no third return", async () => {
    const back = restless(0, "gate");
    back.host.checks = ["red"];
    const fakes: Fakes = {
      ...back.fakes,
      "gate.returnCi.v1": async () => {
        back.host.head++;
        return returned;
      },
    };
    await lab.item(
      { ...ticket, workDefinition: cappedTicket(entry.definition), historySoftLimit: 1 },
      fakes,
      async (item) => {
        await item.called("approval.request.v1");
        await approve(item, "appr-1");
        await item.called("approval.request.v1", 2);
        await sendBack(item, back, "appr-1-next", 0);
        await item.called("approval.request.v1", 3);
        await approve(item, "appr-1-next-next");
        const { item: end, edgeCounters, continuedRuns } = await item.result();
        if (!(continuedRuns > 0)) expect.unreachable();
        expect(end).toMatchObject({ tag: "failed", reasonRef: "ci_returns_exhausted" });
        expect(edgeCounters).toStrictEqual({ impl_passed: 3, ship_sent_back: 2, ship_ci_failed: 1 });
        if (item.inputs("gate.returnCi.v1").length !== 1) expect.unreachable();
      },
    );
  });

  // Why: main moves several times an hour, and the agent went on from its own commit. An ended ticket costs the whole work.
  // The broker can still refuse the proof of that push.
  for (const [found, unproved] of [
    ["start", false],
    ["gate", false],
    ["merge", false],
    ["merge", true],
  ] as const) {
    it(`a move found at the ${found} after a return ${unproved ? "ends the item when the push is unproved" : "is joined and merged under a new approval"}`, async () => {
      const back = restless(0, "gate");
      back.host.checks = ["red"];
      const { "effect.dispatch.v1": dispatch, "gate.joinBase.v1": join } = back.fakes;
      if (!(dispatch && join)) expect.unreachable();
      let moved = false;
      const fakes: Fakes = {
        ...back.fakes,
        "effect.dispatch.v1": async (request) => {
          const { stepId, operationId } = request;
          if (found !== "merge" || moved || back.host.head !== 2 || stepId !== "merge") return dispatch(request);
          moved = true;
          return { stepId, operationId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
        },
        "gate.joinBase.v1": async (request) => {
          if (request.number === 1 && found !== "start") return { variant: "unmoved" };
          return unproved ? { variant: "refused", reason: "base_moved_after_push" } : join(request);
        },
        "gate.returnCi.v1": async () => {
          back.host.head++;
          back.host.checks = ["green"];
          if (found === "gate") back.main.moves = 1;
          return returned;
        },
      };
      await lab.item({ ...ticket, historySoftLimit: 1 }, fakes, async (item) => {
        const asked = ["appr-1", "appr-1-next", ...(found === "merge" && !unproved ? ["appr-1-next-next"] : [])];
        for (const [i, approvalId] of asked.entries()) {
          await item.called("approval.request.v1", i + 1);
          await approve(item, approvalId);
        }
        const { item: end } = await item.result();
        if (unproved) expect(end).toMatchObject({ tag: "failed", reasonRef: "base_moved_after_push" });
        else if (end.tag !== "closed") expect.unreachable();
        const joins = item.inputs("gate.joinBase.v1") as { number: number; pushed?: object }[];
        expect(joins.map(({ number, pushed }) => [number, pushed !== undefined])).toStrictEqual(
          found === "start"
            ? [[1, false]]
            : [
                [1, false],
                [2, found === "merge"],
              ],
        );
        const merged = back.host.sent.filter((sent) => sent.endsWith("merge"));
        expect(merged).toStrictEqual(unproved ? [] : ["op-key-2.2 merge"]);
      });
    });
  }

  // Why: the return already allowed one more approval for the one it ended. The join of the correction must not add another.
  it("a joined correction allows no more withdrawals than any other change", async () => {
    const { host, fakes } = restless(0, "gate");
    host.checks = ["red"];
    const back: Fakes = {
      ...fakes,
      "gate.returnCi.v1": async () => {
        host.head++;
        return returned;
      },
    };
    await lab.item(ticket, back, async (item) => {
      await approve(item, "appr-1");
      await withdraw(item, 2, 21);
      if ((await item.result()).lastEscalation !== "approvals_exhausted") expect.unreachable();
      if (item.inputs("approval.request.v1").length !== 21) expect.unreachable();
      if (item.inputs("gate.joinBase.v1").length !== 1) expect.unreachable();
    });
  });

  // Why: the answer is stored. Asked for again it would use up another of the joins.
  for (const answer of ["unmoved", "joined"] as const)
    it(`a runtime revoked while the correction is joined keeps the answer ${answer}`, async () => {
      const { host, fakes } = restless(0, "gate");
      const { "gate.joinBase.v1": joinBase } = fakes;
      if (!joinBase) expect.unreachable();
      host.checks = ["red"];
      const working = Promise.withResolvers<void>();
      const slow: Fakes = {
        ...fakes,
        ...ANOTHER_RUNTIME,
        "gate.returnCi.v1": async () => {
          host.head++;
          host.checks = ["green"];
          return returned;
        },
        "gate.joinBase.v1": async (request) => {
          await working.promise;
          return answer === "joined" ? joinBase(request) : { variant: "unmoved" };
        },
      };
      await lab.item(ticket, slow, async (item) => {
        await approve(item, "appr-1");
        await item.until("joining", (s) => s.shipPhase === "joining");
        await item.signal("pipeline.runtimeRevoked.v1", {
          revocationId: "revo-1",
          componentDigest: DIGEST,
          scope: { projectId: PROJECT },
          effectiveAt: AT,
          affectedManifestRefs: ["rt-1"],
        });
        working.resolve();
        await approve(item, "appr-1-next");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (item.inputs("gate.joinBase.v1").length !== 1) expect.unreachable();
        const resolved = item.inputs("releases.resolveRuntime.v1") as { trigger: { variant: string } }[];
        if (resolved.filter(({ trigger }) => trigger.variant === "runtime_revoked").length !== 1) expect.unreachable();
        expect(host.sent.at(-1)).toBe(answer === "joined" ? "op-key-2.2 merge" : "op-key-2 merge");
      });
    });

  // Why: the correction and main can change the same lines. The owner needs the files, and nothing more may be sent.
  it("a correction that clashes with the target branch ends the item with the files", async () => {
    const { host, fakes } = codeHost(["red"]);
    const clash: Fakes = {
      ...fakes,
      "gate.returnCi.v1": async () => returned,
      "gate.joinBase.v1": async () => ({ variant: "refused", reason: "base_clash:src_a.ts" }),
    };
    await lab.item(ticket, clash, async (item) => {
      await approve(item, "appr-1");
      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "base_clash:src_a.ts" });
      expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr"]);
      if (item.inputs("gate.planShip.v1").length !== 1) expect.unreachable();
    });
  });

  for (const command of ["pause", "cancel"] as const) {
    it(`a ${command} during the return holds back the next writer`, async () => {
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
          if ((await item.state()).item.tag !== "paused") expect.unreachable();
          if ((await item.runStarts()).length !== 1) expect.unreachable();
          await item.command({ variant: "resume" });
          await approve(item, "appr-1-next");
          if ((await item.result()).item.tag !== "closed") expect.unreachable();
        } else {
          if ((await item.result()).item.tag !== "cancelled") expect.unreachable();
          if ((await item.runStarts()).length !== 1) expect.unreachable();
        }
      });
    });
  }

  it("an unfinished rerun uses the original two-hour CI deadline without a writer return", async () => {
    const { fakes, host } = codeHost(["pending"]);
    const dispatch = fakes["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
    let polls = 0;
    const waiting: Fakes = {
      ...fakes,
      "effect.dispatch.v1": async (request) => {
        const answer = await dispatch(request);
        if (request.stepId !== "merge" || ++polls === 1) return answer;
        return { ...answer, recoveryRef: "ci_failed:test" };
      },
    };
    await lab.item(ticket, waiting, async (item) => {
      await approve(item, "appr-1");
      expect((await item.result()).item.tag).toBe("failed");
      expect(polls).toBe(120);
      expect(item.inputs("gate.returnCi.v1")).toHaveLength(0);
      expect(host.sent).toStrictEqual(["op-key-1 push", "op-key-1 pr"]);
    });
  });

  // The broker can recover a lost denial after the original wait has run out.
  it("a late dispatch answer gets no new time for a return", async () => {
    const { fakes } = codeHost(["pending", "red"]);
    const dispatch = fakes["effect.dispatch.v1"];
    if (!dispatch) expect.unreachable();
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
      expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: "ci_wait_exhausted" });
      expect(item.inputs("gate.returnCi.v1")).toStrictEqual([]);
    });
  });

  for (const [reason, reply] of [
    ["ci_returns_exhausted", { variant: "exhausted" }],
    ["ci_wait_exhausted", { variant: "ineligible", reason: "ci_wait_exhausted" }],
    ["ci_return_unconfirmed", null],
  ] as const) {
    it(`${reason} starts no run and only an unanswered call escalates`, async () => {
      const { fakes } = codeHost(["red"]);
      const ask = async () => {
        if (!reply) throw new Error("no answer");
        return reply;
      };
      await lab.item(ticket, { ...fakes, "gate.returnCi.v1": ask }, async (item) => {
        await approve(item, "appr-1");
        const { item: end, edgeCounters } = await item.result();
        expect(end).toMatchObject({ tag: "failed", reasonRef: reason });
        if (edgeCounters[reply ? "ship_ci_failed" : "ship_escalate"] !== 1) expect.unreachable();
        if ((await item.runStarts()).length !== 1) expect.unreachable();
        expect(item.inputs("gate.returnCi.v1").length).toBe(reply ? 1 : 2);
      });
    });
  }
});
