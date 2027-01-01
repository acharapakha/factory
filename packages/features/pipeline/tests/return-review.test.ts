import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { ReviewReturn, ReviewReturnRequest, TransitionRecordRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, codeHost, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, cappedTicket, DIGEST, healthy, Lab, PROJECT, resolved, shippedType } from "./harness.ts";

describe("a review before approval", () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const ticket = { stagePlans, workDefinition: entry.definition };
  const returned = { variant: "returned", ref: "finding-1", number: 1 } as const;
  const finishedCommit = (head: () => number): Fakes => {
    const read = healthy()["pipeline.readRound.v1"];
    if (!read) expect.unreachable();
    return {
      "pipeline.readRound.v1": async (request) => ({ ...(await read(request)), finishedRevision: `head-${head()}` }),
    };
  };

  for (const outcome of ["approve", "object", "old definition"] as const) {
    it(`an objection that cannot go to the writer, second look: ${outcome}`, async () => {
      const { fakes } = codeHost(["green"]);
      const assess = fakes["gate.assess.v1"];
      const open = fakes["approval.request.v1"];
      if (!(assess && open)) expect.unreachable();
      const old = outcome === "old definition";
      const workDefinition = old
        ? {
            ...entry.definition,
            edges: entry.definition.edges.filter((e) => e.onOutcome !== "second_look"),
            limits: { maxTransitions: 14 },
          }
        : entry.definition;
      let passes = 0;
      const gate: Fakes = {
        ...fakes,
        "releases.resolveRuntime.v1": async () => ({ ...resolved("rt-1"), bigChange: true }),
        "gate.assess.v1": async (request) => {
          const verdict = await assess(request);
          if (!(verdict.variant === "owner_required")) expect.unreachable();
          if (++passes === 2 && outcome === "approve") return verdict;
          return { ...verdict, reasons: ["unfavourable"], secondLook: true };
        },
        "approval.request.v1": async (request) => {
          const result = await open(request);
          if (!(request.variant === "open")) expect.unreachable();
          if (passes === 2 && outcome === "approve") {
            const { approvalId, scopeDigest } = request.approvalScope;
            await lab.env.client.workflow
              .getHandle(`wi/${request.scope.itemId}`)
              .signal("pipeline.approvalResolved.v1", {
                projectId: PROJECT,
                approvalId,
                scopeDigest,
                state: "approved",
              });
          }
          return result;
        },
      };
      const historySoftLimit = outcome === "object" ? 1 : 10000;
      await lab.item({ stagePlans, workDefinition, historySoftLimit }, gate, async (item) => {
        await item.called("approval.request.v1");
        expect(passes).toBe(old ? 1 : 2);
        if (outcome !== "approve") await approve(item, "appr-1");
        const end = await item.result();
        if (end.item.tag !== "closed") expect.unreachable();
        expect(end.edgeCounters.ship_second_look).toBe(old ? undefined : 1);
        if (old) await lab.replayWithDefinition(item, entry.definition);
        if (outcome === "object") {
          if (!end.continuedRuns) expect.unreachable();
        } else {
          const starts = await item.runStarts();
          expect(starts.length).toBe(old ? 3 : 4);
          if (!old) expect(starts[3]?.traversalId).toBe(`trv_second_look_${starts[1]?.traversalId}`);
        }
        if (item.inputs("gate.returnReview.v1").length !== 1) expect.unreachable();
        if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
      });
    });
  }

  it("a review after an owner return can get its own second look before approval", async () => {
    const { host, fakes } = codeHost(["green"]);
    const assess = fakes["gate.assess.v1"];
    if (!assess) expect.unreachable();
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "gate.assess.v1": async (request) => {
        const verdict = await assess(request);
        if (verdict.variant !== "owner_required") expect.unreachable();
        return { ...verdict, reasons: ["unfavourable"], secondLook: true };
      },
    };
    await lab.item({ ...ticket, workDefinition: cappedTicket(entry.definition) }, gate, async (item) => {
      await item.called("approval.request.v1");
      const { approval } = await item.state();
      if (!approval) expect.unreachable();
      host.head++;
      await item.resolveApproval("denied", {
        approvalId: approval.approvalId,
        scopeDigest: approval.scopeDigest,
        sentBack: true,
      });
      await approve(item, "appr-1-next");
      const end = await item.result();
      expect(end.item.tag).toBe("closed");
      expect(end.edgeCounters).toMatchObject({
        impl_passed: 2,
        review_passed: 4,
        ship_second_look: 2,
        ship_sent_back: 1,
      });
      expect(
        (await item.runStarts()).filter(({ traversalId }) => traversalId.startsWith("trv_second_look_")),
      ).toHaveLength(2);
      expect(item.inputs("gate.returnReview.v1")).toHaveLength(2);
    });
  });

  // Why: a remark that was followed must not hold the change. The desk gives the review's yes without a person.
  it("sent back with a remark and followed, the change is delivered without another question", async () => {
    const { host, fakes } = codeHost(["green"]);
    const open = fakes["approval.request.v1"];
    if (!open) expect.unreachable();
    let asked = 0;
    const desk: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "approval.request.v1": async (request) => {
        const result = await open(request);
        if (request.variant !== "open") expect.unreachable();
        if (++asked === 1) return result;
        const { approvalId, scopeDigest } = request.approvalScope;
        await lab.env.client.workflow
          .getHandle(`wi/${request.scope.itemId}`)
          .signal("pipeline.approvalResolved.v1", { projectId: PROJECT, approvalId, scopeDigest, state: "approved" });
        return result;
      },
    };
    await lab.item(ticket, desk, async (item) => {
      await item.called("approval.request.v1");
      const { approval } = await item.state();
      if (!approval) expect.unreachable();
      host.head++;
      const { approvalId, scopeDigest } = approval;
      await item.resolveApproval("denied", { approvalId, scopeDigest, sentBack: true });
      const end = await item.result();
      expect(end.item.tag).toBe("closed");
      expect(end.edgeCounters).toMatchObject({ impl_passed: 2, review_passed: 2, ship_sent_back: 1, ship_passed: 1 });
      expect(host.sent.filter((sent) => sent.endsWith(" merge"))).toHaveLength(1);
    });
  });

  // Why: a remark that was not followed is work for the agent, not a question to its owner.
  it("when the review finds an owner's remark not followed, the change goes back to the agent", async () => {
    const { host, fakes } = codeHost(["green"]);
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "gate.returnReview.v1": async () => {
        if (host.head !== 2) return { variant: "not_needed" };
        host.head++;
        return { ...returned, number: 2 };
      },
    };
    await lab.item(ticket, gate, async (item) => {
      await item.called("approval.request.v1");
      const { approval } = await item.state();
      if (!approval) expect.unreachable();
      host.head++;
      const { approvalId, scopeDigest } = approval;
      await item.resolveApproval("denied", { approvalId, scopeDigest, sentBack: true });
      await item.called("approval.request.v1", 2);
      const asked = (await item.state()).approval;
      if (!asked) expect.unreachable();
      await approve(item, asked.approvalId);
      const { edgeCounters } = await item.result();
      expect(edgeCounters).toMatchObject({ impl_passed: 3, review_passed: 3, ship_sent_back: 2 });
      // The version that missed the remark asked nobody.
      expect(item.inputs("approval.request.v1")).toHaveLength(2);
    });
  });

  // Why: the writer must receive both objections together.
  it("two reviewers look at a big change at once, and their objection uses one return", async () => {
    const { host, fakes } = codeHost(["green"]);
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "releases.resolveRuntime.v1": async () => ({ ...resolved("rt-1"), ...(host.head === 1 && { bigChange: true }) }),
      "gate.returnReview.v1": async () => {
        if (host.head === 2) return { variant: "not_needed" };
        host.head++;
        return returned;
      },
    };
    await lab.item(ticket, gate, async (item) => {
      await approve(item, "appr-2");
      const { edgeCounters } = await item.result();
      expect(edgeCounters).toStrictEqual({ impl_passed: 2, review_passed: 2, ship_sent_back: 1, ship_passed: 1 });
      const ids = (await item.runStarts()).map(({ assignmentId }) => assignmentId);
      const [writer, reviewer] = ids;
      expect<unknown>(ids).toStrictEqual([writer, reviewer, `${reviewer}-design`, writer, reviewer]);
    });
  });

  for (const corrections of [1, 3, 4]) {
    it(
      corrections === 1
        ? "the correction is reviewed and approved"
        : `${corrections} objections go to the writer before approval`,
      async () => {
        const { host, fakes } = codeHost(["green"]);
        const gate: Fakes = {
          ...fakes,
          ...finishedCommit(() => host.head - 1),
          "gate.returnReview.v1": async () => {
            if (host.head > corrections) return { variant: "not_needed" };
            const number = host.head++;
            return { variant: "returned", ref: `finding-${number}`, number };
          },
        };
        await lab.item(ticket, gate, async (item) => {
          const startedAt = await lab.env.currentTimeMs();
          await item.called("gate.returnReview.v1", corrections);
          await item.called("approval.request.v1");
          expect(await lab.env.currentTimeMs()).toBe(startedAt);
          const state = await item.state();
          const entries = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
          expect(entries.flatMap(({ enteredStage }) => enteredStage?.roundHistory ?? [])).toEqual(
            Array.from({ length: Math.max(0, corrections - 2) }, (_, index) => {
              const count = index + 3;
              return {
                count,
                ends: Array.from({ length: count }, (_, round) => ({
                  reason: "review_objection",
                  headRevision: `head-${round + 1}`,
                  durationMs: 0,
                })),
              };
            }),
          );
          const head = corrections + 1;
          if (state.usedApprovals.length !== 1) expect.unreachable();
          if (state.pushTried !== false) expect.unreachable();
          if (state.pushProved) expect.unreachable();
          await approve(item, `appr-${head}`);
          const result = await item.result();
          if (result.item.tag !== "closed") expect.unreachable();
          expect(result.edgeCounters).toStrictEqual({
            impl_passed: head,
            review_passed: head,
            ship_sent_back: corrections,
            ship_passed: 1,
          });
          const calls = item.inputs("gate.returnReview.v1") as ReviewReturnRequest[];
          expect(calls.map(({ approvalId }) => approvalId)).toStrictEqual(
            Array.from({ length: head }, (_, i) => `appr-${i + 1}`),
          );
          expect(calls[0]?.traversalId).not.toBe(calls[1]?.traversalId);
          if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
          expect(item.inputs("gate.joinBase.v1")).toStrictEqual([]);
          expect(host.sent).toStrictEqual(["push", "pr", "merge"].map((step) => `op-key-${head} ${step}`));
        });
      },
    );
  }

  it("an open ticket with the old stored cap goes back to the writer on its third and fourth returns", async () => {
    const { host, fakes } = codeHost(["green"]);
    const unreviewed = shippedType("ticket-first");
    const workDefinition = cappedTicket(unreviewed.entry.definition);
    await lab.item(
      { stagePlans: unreviewed.stagePlans, workDefinition },
      {
        ...fakes,
        ...finishedCommit(() => host.head - 1),
      },
      async (item) => {
        const startedAt = await lab.env.currentTimeMs();
        for (let count = 1; count <= 4; count++) {
          await item.called("approval.request.v1", count);
          const { approval, workDefinition: stored } = await item.state();
          expect(stored).toEqual(workDefinition);
          if (!approval) expect.unreachable();
          const { approvalId, scopeDigest } = approval;
          host.head++;
          await item.resolveApproval("denied", { approvalId, scopeDigest, sentBack: true });
          await item.called("approval.request.v1", count + 1);
          expect(await lab.env.currentTimeMs()).toBe(startedAt);
        }
        await approve(item, "appr-1-next-next-next-next");
        const end = await item.result();
        expect(end.item.tag).toBe("closed");
        expect(end.edgeCounters).toMatchObject({ impl_passed: 5, ship_sent_back: 4 });
        const starts = await item.runStarts();
        expect(starts.filter(({ assignmentId }) => assignmentId === "implement-1")).toHaveLength(5);
      },
    );
  });

  it("waits after consecutive review returns of the same finished writer commit", async () => {
    const { host, fakes } = codeHost(["green"]);
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => 1),
      "gate.returnReview.v1": async () => {
        host.base++;
        return { ...returned, ref: `finding-${host.base}` };
      },
    };
    await lab.item(ticket, gate, async (item) => {
      const { roundRetry, roundFailure } = await item.until("repeated review return", (state) => !!state.roundRetry);
      expect(roundFailure).toBeUndefined();
      expect(roundRetry).toEqual({
        at: new Date((await lab.env.currentTimeMs()) + 60_000).toISOString(),
        reason: "review_objection",
      });
      expect(item.inputs("gate.returnReview.v1")).toHaveLength(3);
      expect(item.inputs("approval.request.v1")).toHaveLength(0);
      await item.command({ variant: "cancel" });
      expect((await item.result()).item.tag).toBe("cancelled");
    });
  });

  it("a review after a failed check records another return and keeps the push proof", async () => {
    const { host, fakes } = codeHost(["red", "green"]);
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "gate.returnCi.v1": async () => {
        host.head++;
        return returned;
      },
      "gate.returnReview.v1": async () => {
        if (host.head !== 2) return { variant: "not_needed" };
        host.head++;
        return { variant: "returned", ref: "finding-2", number: 2 };
      },
    };
    await lab.item(ticket, gate, async (item) => {
      await approve(item, "appr-1");
      await item.called("approval.request.v1", 2);
      if ((await item.state()).pushProved !== true) expect.unreachable();
      await approve(item, "appr-1-next");
      const result = await item.result();
      if (result.item.tag !== "closed") expect.unreachable();
      if (result.edgeCounters.ship_sent_back !== 2) expect.unreachable();
      expect(item.inputs("gate.returnReview.v1")).toHaveLength(3);
      if (item.inputs("gate.joinBase.v1").length !== 2) expect.unreachable();
      expect(host.sent).toStrictEqual([
        "op-key-1 push",
        "op-key-1 pr",
        "op-key-3 push",
        "op-key-3 pr",
        "op-key-3 merge",
      ]);
    });
  });

  it("a final failure leaves the change for approval, even after a withdrawal", async () => {
    await lab.item(
      ticket,
      {
        "gate.returnReview.v1": async () => {
          throw ApplicationFailure.nonRetryable("no answer", "invalid_request");
        },
      },
      async (item) => {
        await item.called("approval.request.v1");
        await item.resolveApproval("voided", { voidCause: "revoked" });
        await approve(item, "appr-1-next");
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        if (item.inputs("gate.returnReview.v1").length !== 1) expect.unreachable();
      },
    );
  });

  for (const sentBack of [true, false]) {
    it(`a revocation during the call keeps the ${sentBack ? "return" : "refusal"}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const gate = Promise.withResolvers<ReviewReturn>();
      const slow: Fakes = {
        ...fakes,
        ...ANOTHER_RUNTIME,
        ...finishedCommit(() => host.head - 1),
        "gate.returnReview.v1": async ({ approvalId }) =>
          approvalId === "appr-1" ? gate.promise : { variant: "not_needed" },
      };
      await lab.item(ticket, slow, async (item) => {
        await item.called("gate.returnReview.v1");
        await item.signal("pipeline.runtimeRevoked.v1", {
          revocationId: "revo-1",
          componentDigest: DIGEST,
          scope: { projectId: PROJECT },
          effectiveAt: AT,
          affectedManifestRefs: ["rt-1"],
        });
        if (sentBack) host.head++;
        gate.resolve(sentBack ? returned : { variant: "not_needed" });
        await approve(item, sentBack ? "appr-2" : "appr-1");
        const result = await item.result();
        if (result.item.tag !== "closed") expect.unreachable();
        expect(result.edgeCounters.ship_sent_back ?? 0).toBe(sentBack ? 1 : 0);
        expect(item.inputs("gate.returnReview.v1").length).toBe(sentBack ? 2 : 1);
        if (item.inputs("gate.planShip.v1").length !== 2) expect.unreachable();
        if (item.inputs("approval.request.v1").length !== 1) expect.unreachable();
      });
    });
  }

  it("a change without a review right before shipping is never sent back by one", async () => {
    const alone = shippedType("ticket-first");
    const { fakes } = codeHost(["green"]);
    await lab.item({ stagePlans: alone.stagePlans, workDefinition: alone.entry.definition }, fakes, async (item) => {
      await approve(item, "appr-1");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(item.inputs("gate.returnReview.v1")).toStrictEqual([]);
    });
  });

  it("a return survives a new workflow run and a target join before approval", async () => {
    const { host, fakes, main } = restless(1, "gate");
    const gate: Fakes = {
      ...fakes,
      ...finishedCommit(() => host.head - 1),
      "gate.returnReview.v1": async ({ approvalId }) => {
        if (host.head === 2) return { variant: "not_needed" };
        expect(approvalId).toBe("appr-1.2");
        host.head++;
        host.base = 1;
        main.moves = 1;
        return returned;
      },
    };
    await lab.item({ ...ticket, historySoftLimit: 1 }, gate, async (item) => {
      await item.called("approval.request.v1");
      expect(host.sent).toEqual([]);
      await approve(item, "appr-2.2");
      const result = await item.result();
      if (result.item.tag !== "closed") expect.unreachable();
      if (!(result.continuedRuns > 0)) expect.unreachable();
      if (result.edgeCounters.ship_sent_back !== 1) expect.unreachable();
      expect(result.edgeCounters.review_passed).toBe(2);
      expect(item.inputs("approval.request.v1")).toHaveLength(1);
      if (item.inputs("gate.returnReview.v1").length !== 2) expect.unreachable();
    });
  });
});
