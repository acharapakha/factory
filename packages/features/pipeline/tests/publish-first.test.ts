// A change that gets its pull request before anybody decides about the merge. In a process of its own for the
// reason that ship-stage.test.ts gives.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { BaseJoinRequest } from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ACCEPTED, ANOTHER_RUNTIME, AT, DIGEST, type Item, Lab, PROJECT, shipPlan, shippedType } from "./harness.ts";

const revocation = {
  revocationId: "revo-1",
  componentDigest: DIGEST,
  scope: { projectId: PROJECT },
  effectiveAt: AT,
  affectedManifestRefs: ["rt-1"],
};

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
  before(async () => {
    lab = await Lab.open();
  });
  after(() => lab.env.teardown());

  const { entry, stagePlans } = shippedType("ticket-first");
  const given = { stagePlans, workDefinition: entry.definition };
  const turns = (item: Item) => item.inputs("pipeline.takeTurn.v1").length;

  // Why: everybody can read the change and its checks before the merge is decided, and publishing holds up no other item.
  test("the pull request is open before the merge asks for its own approval and turn", async () => {
    const { host, fakes } = publishing();
    await lab.item(given, fakes, async (item) => {
      const before = turns(item);
      await approve(item, "publish-1");
      await item.until("asked for the merge", (s) => s.approval?.approvalId === "publish-1-next");
      assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr"]);
      const published = turns(item);
      // Storage isn't asked again about an approval that did its work, or a long wait would fill the history.
      const asked = () =>
        (item.inputs("approval.readAnswer.v1") as { approvalId: string }[]).filter((i) => i.approvalId === "publish-1");
      const answered = asked().length;
      await item.sleep("2 days");
      assert.equal(asked().length, answered);
      await approve(item, "publish-1-next");
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
      assert.equal(turns(item) - published, 1);
      assert.ok(published - before <= 1, "only the agent's turn");
    });
  });

  for (const outcome of ["reviewed", "merged", "red", "cancelled", "withdrawn", "expired"] as const) {
    test(`an outside review wait ends when ${outcome}`, async () => {
      const { host, fakes } = publishing();
      let disposition: "wait" | "merged" | "go_on" = "wait";
      const waiting: Fakes = {
        ...fakes,
        "gate.outsideReview.v1": async () => disposition,
        "pipeline.startWait.v1": async () => ({ variant: "waiting" }),
        "gate.returnCi.v1": async () => ({ variant: "ineligible", reason: "ci_evidence_unsupported" }),
        "pipeline.endWait.v1": async () => ({ status: "granted" }),
      };
      await lab.item(given, waiting, async (item) => {
        await approve(item, "publish-1");
        await item.until("merge approval", (s) => s.approval?.approvalId === "publish-1-next");
        const published = turns(item);
        await approve(item, "publish-1-next");
        await item.called("pipeline.startWait.v1");
        assert.partialDeepStrictEqual(item.inputs("pipeline.startWait.v1"), [{ publication: "publish-1" }]);
        assert.equal(turns(item), published);
        assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr"]);

        if (outcome === "cancelled") {
          await item.command({ variant: "cancel" });
          assert.equal((await item.result()).item.tag, "cancelled");
          assert.equal(item.inputs("pipeline.endWait.v1").length, 0);
          return;
        }
        if (outcome === "expired") {
          assert.partialDeepStrictEqual((await item.result()).item, {
            tag: "failed",
            reasonRef: "outside_review_wait_exhausted",
          });
          assert.equal(item.inputs("gate.outsideReview.v1").length, 30 * 48);
          assert.equal(turns(item), published);
          return;
        }
        disposition = outcome === "merged" ? "merged" : "go_on";
        if (outcome === "red") host.checks = ["red"];
        if (outcome === "withdrawn") {
          const { approval } = await item.state();
          assert.ok(approval);
          await item.resolveApproval("voided", {
            approvalId: approval.approvalId,
            scopeDigest: approval.scopeDigest,
            voidCause: "revoked",
          });
          await approve(item, "publish-1-next-next");
        } else {
          await item.sleep("31 minutes");
        }
        const result = await item.result();
        assert.equal(item.inputs("pipeline.endWait.v1").length, 1);
        assert.equal(turns(item) - published, outcome === "merged" ? 0 : 1);
        if (outcome === "red") {
          assert.partialDeepStrictEqual(result.item, { tag: "failed", reasonRef: "ci_evidence_unsupported" });
          assert.ok(
            item.inputs("effect.dispatch.v1").some((input) => (input as { stepId: string }).stepId === "merge"),
          );
        } else {
          assert.equal(result.item.tag, "closed");
          assert.equal(item.inputs("gate.recordAccepted.v1").length, 1);
          assert.equal(item.inputs("gate.verifyMain.v1").length, 1);
          assert.equal(host.sent.includes("op-key-1 merge"), outcome !== "merged");
        }
      });
    });
  }

  test("a replacement runtime reclaims the place released for outside review", async () => {
    const { host, fakes } = publishing();
    let waiting = false;
    let reviewed = false;
    await lab.item(
      given,
      {
        ...fakes,
        ...ANOTHER_RUNTIME,
        "gate.outsideReview.v1": async () => (reviewed ? "go_on" : "wait"),
        "pipeline.startWait.v1": async () => {
          waiting = true;
          return { variant: "waiting" };
        },
        "pipeline.endWait.v1": async () => {
          waiting = false;
          return { status: "granted" };
        },
        "pipeline.takeTurn.v1": async () => {
          if (waiting) throw ApplicationFailure.nonRetryable("delivery still waiting", "invalid_request");
          return "granted";
        },
      },
      async (item) => {
        await approve(item, "publish-1");
        await approve(item, "publish-1-next");
        await item.called("pipeline.startWait.v1");
        await item.signal("pipeline.runtimeRevoked.v1", revocation);
        await item.until("new merge approval", (s) => s.approval?.approvalId === "publish-1-next-next");
        reviewed = true;
        await approve(item, "publish-1-next-next");
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(item.inputs("pipeline.endWait.v1").length, 1);
        assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
      },
    );
  });

  test("a revocation during acceptance lets an outside merge finish", async () => {
    const { host, fakes } = publishing();
    const recording = Promise.withResolvers<void>();
    const recorded = Promise.withResolvers<void>();
    await lab.item(
      given,
      {
        ...fakes,
        "gate.outsideReview.v1": async () => "merged",
        "gate.recordAccepted.v1": async ({ approvalId }) => {
          recording.resolve();
          await recorded.promise;
          return { ...ACCEPTED, integrityDecisionRef: approvalId };
        },
      },
      async (item) => {
        await approve(item, "publish-1");
        await approve(item, "publish-1-next");
        await recording.promise;
        try {
          await item.signal("pipeline.runtimeRevoked.v1", revocation);
        } finally {
          recorded.resolve();
        }
        assert.equal((await item.result()).item.tag, "closed");
        assert.equal(item.inputs("gate.verifyMain.v1").length, 1);
        assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr"]);
      },
    );
  });

  // Why: a busy host says nothing about the change, and an owner can pause at any time. Neither may cost the ticket or
  // bring back the one approval for everything.
  test("a busy host and a pause during the planning only delay the publication and the merge", async () => {
    const { host, fakes } = publishing();
    const { "gate.planPublication.v1": publication, "gate.planShip.v1": merge } = fakes;
    assert.ok(publication && merge);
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
        assert.ok(!paused, "nothing is planned for a paused item");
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
      assert.equal((await given.result()).item.tag, "closed");
      assert.deepEqual(host.sent, ["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
    });
  });

  // Why: main moves many times while a merge waits. No such move may end an approved change.
  for (const waits of [false, true]) {
    test(`a base that moved ${waits ? "during the wait for checks" : "before the merge"} publishes the joined change`, async () => {
      const { host, fakes } = publishing();
      const dispatch = fakes["effect.dispatch.v1"];
      assert.ok(dispatch);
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
        assert.equal((await item.result()).item.tag, "closed");
        const joins = item.inputs("gate.joinBase.v1") as BaseJoinRequest[];
        assert.deepEqual(
          joins.map(({ number, pushed }) => [number, pushed]),
          [
            [1, undefined],
            [2, undefined],
          ],
        );
        assert.deepEqual(host.sent, [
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
      assert.equal((await item.result()).item.tag, "closed");
      assert.deepEqual(host.sent, [
        "publish-1 push",
        "publish-1 pr",
        "publish-2 push",
        "publish-2 pr",
        "op-key-2 merge",
      ]);
    });
  });
});
