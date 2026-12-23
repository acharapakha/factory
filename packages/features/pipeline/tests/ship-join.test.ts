// A change whose target branch moved before the push, from the first question to the end. In a process of its own for the
// reason that ship-stage.test.ts gives.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { ApplicationFailure } from "@temporalio/workflow";
import { approvalPending, approve, codeHost } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { type Item, Lab, shippedType } from "./harness.ts";

describe("a target branch that moved before the push", () => {
  let lab: Lab;
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    assert.partialDeepStrictEqual((await item.result()).item, { tag: "failed", reasonRef: reason });

  /** A target branch that moves each time the owner said yes, or before they are asked, until `moves` are used up. */
  const restless = (moves: number, found: "gate" | "broker", answer?: Fakes["gate.joinBase.v1"]) => {
    const { host, fakes } = codeHost(["green"]);
    const { "effect.dispatch.v1": dispatch, "gate.assess.v1": assess } = fakes;
    assert.ok(dispatch && assess);
    let left = moves;
    /** Whether the branch moved on from under this operation. */
    const moved = () => {
      left -= 1;
      return left >= 0;
    };
    const all: Fakes = {
      ...fakes,
      "gate.assess.v1": async (request) =>
        found === "gate" && moved()
          ? { variant: "failed", assessmentRef: `assess-${request.operationKey}`, reasonCode: "head_moved" }
          : assess(request),
      "effect.dispatch.v1": async (request) => {
        const { operationId, stepId } = request;
        return found === "broker" && stepId === "push" && moved()
          ? { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] }
          : dispatch(request);
      },
      "gate.joinBase.v1":
        answer ??
        (async () => {
          host.base += 1;
          return { variant: "joined", headRevision: "3".repeat(40), baseRevision: "2".repeat(40) };
        }),
    };
    return { host, fakes: all };
  };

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
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["op-key-1.2 push", "op-key-1.2 pr", "op-key-1.2 merge"]);
      const asked = item.inputs("gate.assess.v1") as { previousApprovalId?: string }[];
      assert.deepEqual(
        asked.map(({ previousApprovalId }) => previousApprovalId),
        [undefined, "appr-1"],
      );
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

  // Why: a branch that never rests must not keep a ticket at work and the owner answering for ever.
  test("a change is joined five times at most", async () => {
    const { host, fakes } = restless(Number.POSITIVE_INFINITY, "gate");
    await lab.item(given, fakes, async (item) => {
      await endsWith(item, "head_moved");
      const joins = item.inputs("gate.joinBase.v1") as { requestId: string }[];
      assert.deepEqual(
        joins.map(({ requestId }) => requestId.split(".").slice(0, 2).join(".")),
        ["join.1", "join.2", "join.3", "join.4", "join.5"],
      );
      assert.deepEqual(host.sent, []);
    });
  });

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
