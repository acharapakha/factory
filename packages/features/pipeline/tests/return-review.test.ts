import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ReviewReturn, ReviewReturnRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, codeHost } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, Lab, PROJECT, resolved, shippedType } from "./harness.ts";

describe("a review before approval", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-with-review");
  const ticket = { stagePlans, workDefinition: entry.definition };
  const returned = { variant: "returned", ref: "finding-1", number: 1 } as const;

  for (const outcome of ["approve", "object", "old definition"] as const) {
    test(`an unsure review before approval, second look: ${outcome}`, async () => {
      const { fakes } = codeHost(["green"]);
      const assess = fakes["gate.assess.v1"];
      const open = fakes["approval.request.v1"];
      assert.ok(assess && open);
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
          assert.ok(verdict.variant === "owner_required");
          if (++passes === 2 && outcome === "approve") return verdict;
          return { ...verdict, reasons: ["unfavourable"], secondLook: true };
        },
        "approval.request.v1": async (request) => {
          const result = await open(request);
          assert.ok(request.variant === "open");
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
        assert.equal(passes, old ? 1 : 2);
        if (outcome !== "approve") await approve(item, "appr-1");
        const end = await item.result();
        assert.equal(end.item.tag, "closed");
        assert.equal(end.edgeCounters.ship_second_look, old ? undefined : 1);
        if (old) await lab.replayWithDefinition(item, entry.definition);
        if (outcome === "object") assert.ok(end.continuedRuns);
        else {
          const starts = await item.runStarts();
          assert.equal(starts.length, old ? 3 : 4);
          if (!old) assert.equal(starts[3]?.traversalId, `trv_second_look_${starts[1]?.traversalId}`);
        }
        assert.equal(item.inputs("gate.returnReview.v1").length, 1);
        assert.equal(item.inputs("approval.request.v1").length, 1);
      });
    });
  }

  // Why: two reviewers can object at once, and the writer still has only so many returns.
  test("two reviewers look at a big change at once, and their objection uses one return", async () => {
    const { host, fakes } = codeHost(["green"]);
    const gate: Fakes = {
      ...fakes,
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
      assert.deepEqual(edgeCounters, { impl_passed: 2, review_passed: 2, ship_sent_back: 1, ship_passed: 1 });
      const ids = (await item.runStarts()).map(({ assignmentId }) => assignmentId);
      const [writer, reviewer] = ids;
      assert.deepEqual(ids, [writer, reviewer, `${reviewer}-design`, writer, reviewer]);
    });
  });

  for (const corrections of [1, 2]) {
    test(
      corrections === 1 ? "the correction is reviewed and approved" : "a third objection goes straight to approval",
      async () => {
        const { host, fakes } = codeHost(["green"]);
        const gate: Fakes = {
          ...fakes,
          "gate.returnReview.v1": async () => {
            if (corrections === 1 && host.head === 2) return { variant: "not_needed" };
            const number = host.head++;
            return { variant: "returned", ref: `finding-${number}`, number };
          },
        };
        await lab.item(ticket, gate, async (item) => {
          await item.called("approval.request.v1");
          const state = await item.state();
          const head = corrections + 1;
          assert.equal(state.usedApprovals.length, 1);
          assert.equal(state.pushTried, false);
          assert.ok(!state.pushProved);
          await approve(item, `appr-${head}`);
          const result = await item.result();
          assert.equal(result.item.tag, "closed");
          assert.deepEqual(result.edgeCounters, {
            impl_passed: head,
            review_passed: head,
            ship_sent_back: corrections,
            ship_passed: 1,
          });
          const calls = item.inputs("gate.returnReview.v1") as ReviewReturnRequest[];
          assert.deepEqual(
            calls.map(({ approvalId }) => approvalId),
            ["appr-1", "appr-2"],
          );
          assert.notEqual(calls[0]?.traversalId, calls[1]?.traversalId);
          assert.equal(item.inputs("approval.request.v1").length, 1);
          assert.deepEqual(item.inputs("gate.joinBase.v1"), []);
          assert.deepEqual(
            host.sent,
            ["push", "pr", "merge"].map((step) => `op-key-${head} ${step}`),
          );
        });
      },
    );
  }

  test("a review after a failed check spends the last return and keeps the push proof", async () => {
    const { host, fakes } = codeHost(["red", "green"]);
    const gate: Fakes = {
      ...fakes,
      "gate.returnCi.v1": async () => {
        host.head++;
        return returned;
      },
      "gate.returnReview.v1": async () => {
        if (host.head === 1) return { variant: "not_needed" };
        host.head++;
        return { variant: "returned", ref: "finding-2", number: 2 };
      },
    };
    await lab.item(ticket, gate, async (item) => {
      await approve(item, "appr-1");
      await item.called("approval.request.v1", 2);
      assert.equal((await item.state()).pushProved, true);
      await approve(item, "appr-1-next");
      const result = await item.result();
      assert.equal(result.item.tag, "closed");
      assert.equal(result.edgeCounters.ship_sent_back, 2);
      assert.equal(item.inputs("gate.returnReview.v1").length, 2);
      assert.equal(item.inputs("gate.joinBase.v1").length, 2);
      assert.deepEqual(host.sent, ["op-key-1 push", "op-key-1 pr", "op-key-3 push", "op-key-3 pr", "op-key-3 merge"]);
    });
  });

  test("a final failure leaves the change for approval, even after a withdrawal", async () => {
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
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(item.inputs("gate.returnReview.v1").length, 1);
      },
    );
  });

  for (const sentBack of [true, false]) {
    test(`a revocation during the call keeps the ${sentBack ? "return" : "refusal"}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const gate = Promise.withResolvers<ReviewReturn>();
      const slow: Fakes = {
        ...fakes,
        ...ANOTHER_RUNTIME,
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
        assert.equal(result.item.tag, "closed");
        assert.equal(result.edgeCounters.ship_sent_back ?? 0, sentBack ? 1 : 0);
        assert.equal(item.inputs("gate.returnReview.v1").length, sentBack ? 2 : 1);
        assert.equal(item.inputs("gate.planShip.v1").length, 2);
        assert.equal(item.inputs("approval.request.v1").length, 1);
      });
    });
  }

  test("a change without a review right before shipping is never sent back by one", async () => {
    const alone = shippedType("ticket-first");
    const { fakes } = codeHost(["green"]);
    await lab.item({ stagePlans: alone.stagePlans, workDefinition: alone.entry.definition }, fakes, async (item) => {
      await approve(item, "appr-1");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(item.inputs("gate.returnReview.v1"), []);
    });
  });

  test("a return survives a new run of the workflow between the review and the gate", async () => {
    const { host, fakes } = codeHost(["green"]);
    const gate: Fakes = {
      ...fakes,
      "gate.returnReview.v1": async () => {
        if (host.head === 2) return { variant: "not_needed" };
        host.head++;
        return returned;
      },
    };
    await lab.item({ ...ticket, historySoftLimit: 1 }, gate, async (item) => {
      await item.called("approval.request.v1");
      await approve(item, "appr-2");
      const result = await item.result();
      assert.equal(result.item.tag, "closed");
      assert.ok(result.continuedRuns > 0);
      assert.equal(result.edgeCounters.ship_sent_back, 1);
      assert.equal(item.inputs("gate.returnReview.v1").length, 2);
    });
  });
});
