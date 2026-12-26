// What the owner says about a change whose target branch moves or whose runtime is revoked. In a process of its own for
// the reason that ship-stage.test.ts gives.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { PipelineApprovalResolved, ReleaseRevoked } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approvalPending, approve, codeHost, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { AT, DIGEST, healthy, type Item, Lab, PROJECT, shippedType } from "./harness.ts";

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

describe("the owner's no beside a join and a revoked runtime", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: reason });
  const joins = (item: Item) => (item.inputs("gate.joinBase.v1") as { number: number }[]).map(({ number }) => number);
  /** Sends the change of this approval back. The agent goes on from its own commit, so main has moved for it again. */
  const sendBack = async (
    item: Item,
    { host, main }: ReturnType<typeof restless>,
    approvalId: string,
    moves: number,
  ) => {
    await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
    const { approval } = await item.state();
    assert.ok(approval);
    host.head += 1;
    host.base = 1;
    main.moves = moves;
    await item.resolveApproval("denied", { approvalId, scopeDigest: approval.scopeDigest, sentBack: true });
  };

  // Why: the agent's next commit doesn't hold what main got meanwhile. Shipped without another join it would be refused,
  // and with the number of the first join the storage would give back the old commit.
  test("a joined change that was sent back is joined again after the agent's next run, and ships", async () => {
    const back = restless(1, "gate");
    await lab.item(given, back.fakes, async (item) => {
      await sendBack(item, back, "appr-1.2", 1);
      await approve(item, "appr-1.2-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(joins(item), [1, 2]);
      assert.deepEqual(back.host.sent, ["op-key-2.2 push", "op-key-2.2 pr", "op-key-2.2 merge"]);
      const asked = item.inputs("gate.assess.v1") as { previousApprovalId?: string }[];
      // The gate hears of the no in the pass after it, for the agent's own commit and for the joined one.
      assert.deepEqual(
        asked.map(({ previousApprovalId }) => previousApprovalId),
        [undefined, undefined, "appr-1.2", "appr-1.2"],
      );
      assert.equal((await item.runStarts()).length, 2);
    });
  });

  // Why: both limits keep a ticket from going on for ever, and each counts over the whole ticket. One that started again
  // with each return would allow fifteen joins. One that took from the other would end a ticket that the owner sent back.
  test("five joins and two returns count side by side", async () => {
    const both = restless(2, "gate");
    await lab.item(given, both.fakes, async (item) => {
      await sendBack(item, both, "appr-1.3", 2);
      await sendBack(item, both, "appr-1.3-next", 2);
      await endsWith(item, "head_moved");
      assert.deepEqual(joins(item), [1, 2, 3, 4, 5]);
      assert.equal((await item.runStarts()).length, 3);
      assert.deepEqual(both.host.sent, []);
    });
    const used = restless(5, "gate");
    await lab.item(given, used.fakes, async (item) => {
      await sendBack(item, used, "appr-1.6", 0);
      await sendBack(item, used, "appr-1.6-next", 0);
      await approve(item, "appr-1.6-next-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(joins(item), [1, 2, 3, 4, 5]);
    });
  });

  /** The desk refuses every request after the first until `open`, as it does when the approval before was answered. */
  const refusing = (fakes: Fakes, desk: { open: boolean }): Fakes => {
    const { "approval.request.v1": request } = fakes;
    assert.ok(request);
    let first = true;
    return {
      ...fakes,
      "approval.request.v1": async (input) => {
        if (!first && !desk.open) throw ApplicationFailure.nonRetryable("late_answer", "invalid_request");
        first = false;
        return request(input);
      },
    };
  };

  // Why: the answer is stored, but its signal finds nobody who waits. The unchanged work would go back to the owner, their
  // words would reach no agent, and one of the two returns would be gone.
  for (const [moment, asks] of [
    ["before the stage starts again", 1],
    ["after it has asked again", 2],
  ] as const)
    for (const sentBack of [true, false])
      test(`${sentBack ? "a return" : "a rejection"} that comes ${moment} under another runtime counts`, async () => {
        const { host, fakes } = codeHost(["green"]);
        const desk = { open: false };
        const selected = Promise.withResolvers<void>();
        const { "releases.resolveRuntime.v1": select } = healthy();
        assert.ok(select);
        let revoked = false;
        let selecting = false;
        const slow: Fakes = {
          ...refusing(fakes, desk),
          "releases.resolveRuntime.v1": async (request) => {
            selecting = revoked;
            if (asks === 1 && revoked) await selected.promise;
            return select(request);
          },
        };
        await lab.item(given, slow, async (item) => {
          await item.until("asked", approvalPending);
          const { approval } = await item.state();
          assert.ok(approval);
          revoked = true;
          await item.signal("pipeline.runtimeRevoked.v1", revocation);
          if (asks === 1) await item.until("selecting", () => selecting);
          else await item.until("asked again", () => item.inputs("approval.request.v1").length === 2);
          host.head += sentBack ? 1 : 0;
          const { approvalId, scopeDigest } = approval;
          await item.resolveApproval("denied", { approvalId, scopeDigest, ...(sentBack && { sentBack }) });
          desk.open = true;
          selected.resolve();
          if (sentBack) {
            const next = asks === 1 ? "appr-1-next" : "appr-1-next-next";
            await approve(item, next);
            assert.equal((await item.result()).item.tag, "closed");
            assert.deepEqual(host.sent, ["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
            assert.equal((await item.runStarts()).length, 2);
          } else {
            await endsWith(item, "rejected");
            assert.deepEqual(host.sent, []);
          }
          assert.equal(item.inputs("approval.request.v1").length, asks + (sentBack ? 1 : 0));
        });
      });

  // Why: whoever takes an approval back wants to be asked again. A refusal that nothing explains still ends the ticket.
  for (const [name, answer] of [
    ["an approval that was taken back is asked for again", { state: "voided", voidCause: "revoked" }],
    ["a refused request without an answer to the one before ends the ticket", undefined],
  ] as const satisfies readonly (readonly [string, Partial<PipelineApprovalResolved> | undefined])[])
    test(`after a revoked runtime ${name}`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const desk = { open: false };
      await lab.item(given, refusing(fakes, desk), async (item) => {
        await item.until("asked", approvalPending);
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("asked again", () => item.inputs("approval.request.v1").length === 2);
        if (!answer) return endsWith(item, "approval_mismatch");
        desk.open = true;
        await item.resolveApproval("approved");
        await item.resolveApproval(answer.state, answer);
        await approve(item, "appr-1-next-next");
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(host.sent.length, 3);
      });
    });
});
