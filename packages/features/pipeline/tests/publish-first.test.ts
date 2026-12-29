// A change that gets its pull request before anybody decides about the merge. In a process of its own for the
// reason that ship-stage.test.ts gives.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BaseJoinRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { type Item, Lab, shipPlan, shippedType } from "./harness.ts";

/** The gate's two plans for one head: push and pull request first, and the merge alone once those are on the host. */
function publishing(ci: "green" | "red" = "green") {
  const { host, fakes } = restless(0, "broker");
  host.checks = [ci];
  const head = () => (host.base === 1 ? `${host.head}` : `${host.head}.${host.base}`);
  const all: Fakes = {
    ...fakes,
    "gate.planPublication.v1": async (request) => {
      const { proposal } = shipPlan(request, head());
      const operationKey = `publish-${head()}`;
      if (host.sent.includes(`${operationKey} pr`)) return { variant: "not_now" };
      const steps = proposal.steps.slice(0, 2);
      return { variant: "planned", plan: { proposal: { ...proposal, operationKey, effectClass: "open_pr", steps } } };
    },
    "gate.planShip.v1": async (request) => {
      const { proposal, mergeStepId } = shipPlan(request, head());
      const steps = proposal.steps.slice(2).map((step) => ({ ...step, dependsOn: [] }));
      return { proposal: { ...proposal, steps }, mergeStepId };
    },
  };
  return { host, fakes: all };
}

describe("a change that is published first", () => {
  let lab: Lab;
  beforeAll(async () => {
    lab = await Lab.open();
  });
  afterAll(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const turns = (item: Item) => item.inputs("pipeline.takeTurn.v1").length;

  // Why: everybody can read the change and its checks before the merge is decided, and publishing holds up no other item.
  test("the pull request is open before the merge asks for its own approval and turn", async () => {
    const { host, fakes } = publishing();
    await lab.item(given, fakes, async (item) => {
      const beforeAll = turns(item);
      await approve(item, "publish-1");
      await item.until("asked for the merge", (s) => s.approval?.approvalId === "publish-1-next");
      expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr"]);
      const published = turns(item);
      // Storage isn't asked again about an approval that did its work, or a long wait would fill the history.
      const asked = () =>
        (item.inputs("approval.readAnswer.v1") as { approvalId: string }[]).filter((i) => i.approvalId === "publish-1");
      const answered = asked().length;
      await item.sleep("2 days");
      if (asked().length !== answered) expect.unreachable();
      await approve(item, "publish-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
      if (item.inputs("gate.outsideReview.v1").length !== 0) expect.unreachable();
      if (item.inputs("pipeline.startWait.v1").length !== 0) expect.unreachable();
      if (item.inputs("gate.verifyMain.v1").length !== 1) expect.unreachable();
      if (turns(item) - published !== 1) expect.unreachable();
      if (!(published - beforeAll <= 1)) expect.unreachable("only the agent's turn");
    });
  });

  // Why: a busy host says nothing about the change, and an owner can pause at any time. Neither may cost the ticket or
  // bring back the one approval for everything.
  test("a busy host and a pause during the planning only delay the publication and the merge", async () => {
    const { host, fakes } = publishing();
    const { "gate.planPublication.v1": publication, "gate.planShip.v1": merge } = fakes;
    if (!(publication && merge)) expect.unreachable();
    let asked = 0;
    let paused = false;
    let item: Item | undefined;
    const slow: Fakes = {
      ...fakes,
      "gate.planPublication.v1": async (request) => {
        asked += 1;
        if (asked === 1) throw ApplicationFailure.nonRetryable("busy", "host_unreadable");
        if (asked === 3) {
          await item?.command({ variant: "pause" });
          paused = true;
        }
        return publication(request);
      },
      "gate.planShip.v1": async (request) => {
        if (paused) expect.unreachable("nothing is planned for a paused item");
        return merge(request);
      },
    };
    await lab.item(given, slow, async (given) => {
      item = given;
      await given.called("gate.planPublication.v1");
      await given.sleep("2 minutes");
      await approve(given, "publish-1");
      await given.until("paused", () => paused);
      await given.sleep("2 minutes");
      paused = false;
      await given.command({ variant: "resume" });
      await approve(given, "publish-1-next");
      if ((await given.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
    });
  });

  // Why: main moves many times while a merge waits. No such move may end an approved change.
  for (const waits of [false, true]) {
    test(`a base that moved ${waits ? "during the wait for checks" : "before the merge"} publishes the joined change`, async () => {
      const { host, fakes } = publishing();
      const dispatch = fakes["effect.dispatch.v1"];
      if (!dispatch) expect.unreachable();
      let asked = 0;
      const moved: Fakes = {
        ...fakes,
        "effect.dispatch.v1": async (request) => {
          const { operationId, stepId } = request;
          if (stepId !== "merge" || host.base > 2) return dispatch(request);
          asked += 1;
          if (waits && asked % 2) return { operationId, stepId, receiptState: "proposed", observationRefs: [] };
          return { operationId, stepId, receiptState: "denied", recoveryRef: "base_moved", observationRefs: [] };
        },
      };
      await lab.item(given, moved, async (item) => {
        for (let n = 0; n < 6; n += 1) {
          await approve(item, `publish-1${"-next".repeat(n)}`);
          if (waits && n % 2 && n < 5) await item.sleep("2 minutes");
        }
        if ((await item.result()).item.tag !== "closed") expect.unreachable();
        const joins = item.inputs("gate.joinBase.v1") as BaseJoinRequest[];
        expect(joins.map(({ number, pushed }) => [number, pushed])).toStrictEqual([
          [1, undefined],
          [2, undefined],
        ]);
        expect(host.sent).toStrictEqual([
          ...["1", "1.2", "1.3"].flatMap((head) => [`publish-${head} push`, `publish-${head} pr`]),
          "op-key-1.3 merge",
        ]);
      });
    });
  }

  // Why: a red check is the usual reason to correct a change, and its correction belongs on the same pull request.
  test("a change that goes back after a red check is published again before the next merge", async () => {
    const { host, fakes } = publishing("red");
    const returning: Fakes = {
      ...fakes,
      "gate.returnCi.v1": async () => {
        host.head += 1;
        host.checks = ["green"];
        return { variant: "returned", ref: "finding-1", number: 1 };
      },
      "gate.joinBase.v1": async () => ({ variant: "unmoved" }),
    };
    await lab.item(given, returning, async (item) => {
      for (let n = 0; n < 4; n += 1) await approve(item, `publish-1${"-next".repeat(n)}`);
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual([
        "publish-1 push",
        "publish-1 pr",
        "publish-2 push",
        "publish-2 pr",
        "op-key-2 merge",
      ]);
    });
  });
});
