// What the owner says about a change whose target branch moves or whose runtime is revoked. In a process of its own for
// the reason that ship-stage.test.ts gives.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ReleaseRevoked } from "@acharapakha/factory-contracts";
import { approvalPending, approve, codeHost, restless, sendBack } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, shippedType } from "./harness.ts";

const revocation: ReleaseRevoked = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

describe("the owner's no beside a join and a revoked runtime", () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const endsWith = async (item: Item, reason: string) =>
    expect((await item.result()).item).toMatchObject({ tag: "failed", reasonRef: reason });
  const joins = (item: Item) => (item.inputs("gate.joinBase.v1") as { number: number }[]).map(({ number }) => number);

  // Why: the agent's next commit doesn't hold what main got meanwhile. Shipped without another join it would be refused,
  // and with the number of the first join the storage would give back the old commit.
  test("a joined change that was sent back is joined again after the agent's next run, and ships", async () => {
    const back = restless(1, "gate");
    await lab.item(given, back.fakes, async (item) => {
      await sendBack(item, back, "appr-1.2", 1);
      await approve(item, "appr-1.2-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(joins(item)).toStrictEqual([1, 2]);
      expect(back.host.sent).toStrictEqual(["op-key-2.2 push", "op-key-2.2 pr", "op-key-2.2 merge"]);
      const asked = item.inputs("gate.assess.v1") as { previousApprovalId?: string }[];
      // The gate hears of the no in the pass after it, for the agent's own commit and for the joined one.
      expect(asked.map(({ previousApprovalId }) => previousApprovalId)).toStrictEqual([
        undefined,
        undefined,
        "appr-1.2",
        "appr-1.2",
      ]);
      if ((await item.runStarts()).length !== 2) expect.unreachable();
    });
  });

  // Why: a returned change meets the target branch again. Its joins must neither use up its returns nor end the ticket.
  test("six joins leave both returns to the ticket", async () => {
    const both = restless(2, "gate");
    await lab.item(given, both.fakes, async (item) => {
      await sendBack(item, both, "appr-1.3", 2);
      await sendBack(item, both, "appr-1.3-next", 2);
      await approve(item, "appr-1.3-next-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(joins(item)).toStrictEqual([1, 2, 3, 4, 5, 6]);
      if ((await item.runStarts()).length !== 3) expect.unreachable();
    });
  });

  // Why: the answer is stored, but its signal finds nobody who waits. The unchanged work would go back to the owner, their
  // words would reach no agent, and one of the two returns would be gone.
  for (const sentBack of [true, false])
    test(`${sentBack ? "a return" : "a rejection"} that comes before the stage starts again counts`, async () => {
      const { host, fakes } = codeHost(["green"]);
      const selected = Promise.withResolvers<void>();
      const { "releases.resolveRuntime.v1": select } = ANOTHER_RUNTIME;
      if (!select) expect.unreachable();
      let revoked = false;
      let selecting = false;
      const slow: Fakes = {
        ...fakes,
        "releases.resolveRuntime.v1": async (request) => {
          selecting = revoked;
          if (revoked) await selected.promise;
          return select(request);
        },
      };
      await lab.item(given, slow, async (item) => {
        await item.until("asked", approvalPending);
        revoked = true;
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("selecting", () => selecting);
        host.head += sentBack ? 1 : 0;
        await item.resolveApproval("denied", sentBack ? { sentBack } : {});
        selected.resolve();
        if (sentBack) {
          await approve(item, "appr-1-next");
          if ((await item.result()).item.tag !== "closed") expect.unreachable();
          expect(host.sent).toStrictEqual(["op-key-2 push", "op-key-2 pr", "op-key-2 merge"]);
          if ((await item.runStarts()).length !== 2) expect.unreachable();
        } else {
          await endsWith(item, "rejected");
          expect(host.sent).toStrictEqual([]);
        }
        expect(item.inputs("approval.request.v1").length).toBe(sentBack ? 2 : 1);
      });
    });
});
