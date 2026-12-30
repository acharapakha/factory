// A change that gets its pull request before anybody decides about the merge.

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type {
  BaseJoinRequest,
  Digest,
  RoundSettlementRequest,
  RoundState,
  StepDispatchRequest,
  TransitionRecordRequest,
} from "@acharapakha/factory-contracts";
import { ApplicationFailure } from "@temporalio/workflow";
import { approve, restless } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { healthy, type Item, Lab, shipPlan, shippedType, stepDigest } from "./harness.ts";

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
  it("the pull request is open before the merge asks for its own approval and turn", async () => {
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
      expect(item.inputs("gate.outsideReview.v1")).toHaveLength(0);
      await item.sleep("2 days");
      if (asked().length !== answered) expect.unreachable();
      const conflictChecks = item.inputs("gate.outsideReview.v1").length;
      expect(conflictChecks).toBeGreaterThan(0);
      await approve(item, "publish-1-next");
      if ((await item.result()).item.tag !== "closed") expect.unreachable();
      expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
      expect(item.inputs("gate.outsideReview.v1")).toHaveLength(conflictChecks);
      if (item.inputs("pipeline.startWait.v1").length !== 0) expect.unreachable();
      if (item.inputs("gate.verifyMain.v1").length !== 1) expect.unreachable();
      if (turns(item) - published !== 1) expect.unreachable();
      if (!(published - beforeAll <= 1)) expect.unreachable("only the agent's turn");
    });
  });

  it("joins and sends a clash to the writer and reviewer while the merge approval is unanswered", async () => {
    const { entry, stagePlans } = shippedType("ticket-with-review");
    const { host, fakes } = publishing();
    let joins = 0;
    let closePending: () => void;
    await lab.item(
      { stagePlans, workDefinition: entry.definition },
      {
        ...fakes,
        "gate.outsideReview.v1": async (input) => {
          if (input.closePending) closePending();
          return "conflict";
        },
        "gate.joinBase.v1": async () => {
          if (++joins !== 1) return { variant: "unmoved" };
          host.head += 1;
          return { variant: "refused", reason: "base_clash:change.ts" };
        },
      },
      async (item) => {
        await approve(item, "publish-1");
        const { approval } = await item.until(
          "asked for the merge",
          (s) => s.approval?.approvalId === "publish-1-next",
        );
        if (!approval) expect.unreachable();
        closePending = () => {
          const { approvalId, scopeDigest } = approval;
          item.storeAnswer("voided", { approvalId, scopeDigest, voidCause: "target_changed" });
        };
        await item.sleep("29 minutes");
        expect(item.inputs("gate.outsideReview.v1")).toHaveLength(0);
        await item.sleep("2 minutes");
        const repairing = await item.until("asked for the repaired change", (s) =>
          s.usedApprovals.some(
            ({ operationKey, answer }) => operationKey === "publish-2" && answer?.state === "pending",
          ),
        );
        expect(item.inputs("gate.outsideReview.v1")).toHaveLength(2);
        const history = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
        const entered = history.flatMap(({ enteredStage }) => (enteredStage ? [enteredStage.stageId] : []));
        expect(entered.filter((stage) => stage === "implement" || stage === "review")).toEqual([
          "implement",
          "review",
          "implement",
          "review",
        ]);
        expect(repairing.lastEscalation).toBe("base_clash:change.ts");
        expect(host.sent).toEqual(["publish-1 push", "publish-1 pr"]);
        expect(repairing.usedApprovals[0]?.answer).toMatchObject({
          approvalId: "publish-1-next",
          state: "voided",
          voidCause: "target_changed",
        });
        expect(repairing.approval?.approvalId).not.toBe("publish-1-next");
        expect(repairing.edgeCounters).not.toHaveProperty("ship_sent_back");
      },
    );
  });

  for (const answer of ["pending", "approved", "denied"] as const) {
    it(
      answer === "pending"
        ? "closes the pending merge approval before entering review for a joined change"
        : `keeps an owner answer of ${answer} stored while the conflict repair is closing the approval`,
      async () => {
        const { entry, stagePlans } = shippedType("ticket-with-review");
        const { host, fakes } = publishing();
        const { "gate.assess.v1": assess, "gate.joinBase.v1": join } = fakes;
        const record = healthy()["pipeline.recordTransition.v1"];
        if (!assess || !join || !record) expect.unreachable();
        const open = fakes["approval.request.v1"];
        if (!open) expect.unreachable();
        let item: Item;
        let reviewedJoin = false;
        let mergeDigest: Digest | undefined;
        let mergeState: "pending" | "approved" | "denied" | "voided" = "pending";
        await lab.item(
          { stagePlans, workDefinition: entry.definition },
          {
            ...fakes,
            "approval.request.v1": async (request) => {
              const result = await open(request);
              if (request.variant === "open" && request.approvalScope.approvalId === "publish-1-next")
                mergeDigest = request.approvalScope.scopeDigest;
              return result;
            },
            "gate.outsideReview.v1": async (input) => {
              if (input.closePending && mergeDigest) {
                mergeState = answer === "pending" ? "voided" : answer;
                item.storeAnswer(mergeState, {
                  approvalId: input.approvalId,
                  scopeDigest: mergeDigest,
                  ...(mergeState === "voided" && { voidCause: "target_changed" }),
                });
                return mergeState === "voided" ? "conflict" : "go_on";
              }
              return "conflict";
            },
            "gate.assess.v1": async (request) => {
              const verdict = await assess(request);
              return host.base === 2 && !reviewedJoin && verdict.variant === "owner_required"
                ? { ...verdict, reviewAfterJoin: true }
                : verdict;
            },
            "gate.joinBase.v1": join,
            "pipeline.recordTransition.v1": async (input) => {
              if (mergeDigest && (mergeState === "pending" || mergeState === "approved") && input.enteredStage)
                throw ApplicationFailure.nonRetryable("APPROVAL_PENDING", "stale_revision");
              if (host.base === 2 && input.enteredStage?.stageId === "review") reviewedJoin = true;
              return record(input);
            },
          },
          async (running) => {
            item = running;
            await approve(item, "publish-1");
            await item.until("asked for the merge", (s) => s.approval?.approvalId === "publish-1-next");
            await item.sleep("31 minutes");
            if (answer !== "pending") {
              if (answer === "approved") expect((await item.result()).item.tag).toBe("closed");
              else {
                const denied = await item.until("the denial is recorded", (s) => s.approval?.state === "denied");
                expect(denied.approval?.approvalId).toBe("publish-1-next");
                expect(item.inputs("effect.dispatch.v1")).toHaveLength(2);
              }
              expect(item.inputs("gate.joinBase.v1")).toHaveLength(0);
              expect(host.sent).toEqual([
                "publish-1 push",
                "publish-1 pr",
                ...(answer === "approved" ? ["op-key-1 merge"] : []),
              ]);
              return;
            }
            const transitions = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
            expect(transitions.find(({ toState }) => toState === "failed")).toBeUndefined();
            expect(transitions.filter(({ enteredStage }) => enteredStage?.stageId === "review")).toHaveLength(2);
          },
        );
      },
    );
  }

  for (const legacy of [true, false]) {
    it(
      legacy
        ? "a proved push finishes its publication under the old approval before another round"
        : "a recovered publication goes on to merge in the same traversal",
      async () => {
        const { host, fakes } = publishing();
        const store = healthy();
        const { "pipeline.readRound.v1": read, "pipeline.recordTransition.v1": record } = store;
        const { "effect.dispatch.v1": dispatch, "effect.settleRound.v1": probe } = fakes;
        if (!read || !record || !dispatch || !probe) expect.unreachable();
        let shipment: RoundState["shipment"];
        let sentPush: StepDispatchRequest | undefined;
        let completedPublication: RoundState["completedPublication"];
        const probePublication = async (input: RoundSettlementRequest) => {
          const result = await probe(input);
          if (shipment && sentPush && input.stepId === "push") {
            const { operationKey, approval } = sentPush;
            if (!approval) expect.unreachable();
            shipment = {
              ...shipment,
              stepId: "pr",
              publication: {
                operationKey,
                approval: { ...approval, stepScopeDigest: stepDigest("pr", operationKey) },
              },
            };
          } else if (input.stepId === "pr") {
            if (!legacy && sentPush && shipment)
              completedPublication = { operationKey: sentPush.operationKey, traversalId: shipment.traversalId };
            shipment = undefined;
          }
          return result;
        };
        await lab.item(
          given,
          {
            ...store,
            ...fakes,
            "gate.joinBase.v1": async () => ({ variant: "unmoved" }),
            "pipeline.readRound.v1": async (input) => ({
              ...(await read(input)),
              ...(shipment && { shipment }),
              ...(completedPublication && { completedPublication }),
            }),
            "pipeline.recordTransition.v1": async (input) => {
              if (shipment && input.enteredStage)
                throw ApplicationFailure.nonRetryable("SHIPMENT_PENDING", "stale_revision");
              return record(input);
            },
            "effect.dispatch.v1": async (input) => {
              const result = await dispatch(input);
              if (input.stepId === "push") {
                const {
                  operationId,
                  scope: { traversalId },
                  stepId,
                } = input;
                if (!traversalId) expect.unreachable();
                sentPush = input;
                shipment = { operationId, traversalId, stepId };
                throw ApplicationFailure.nonRetryable("lost", "invalid_request");
              }
              if (input.stepId === "pr" && shipment) {
                const { publication: _, ...pending } = shipment;
                shipment = pending;
              }
              return result;
            },
            "effect.probe.v1": probePublication,
            "effect.settleRound.v1": probePublication,
          },
          async (item) => {
            await approve(item, "publish-1");
            await item.called("pipeline.readRound.v1");
            await item.sleep("10 minutes");
            await approve(item, "publish-1-next");
            expect((await item.result()).item.tag).toBe("closed");
            expect(host.sent).toStrictEqual(["publish-1 push", "publish-1 pr", "op-key-1 merge"]);
            const [push, pr, merge] = item.inputs("effect.dispatch.v1") as StepDispatchRequest[];
            expect(pr?.scope).toEqual(push?.scope);
            expect(pr?.approval?.approvalId).toBe(push?.approval?.approvalId);
            if (legacy) expect(merge?.scope.traversalId).not.toBe(push?.scope.traversalId);
            else expect(merge?.scope.traversalId).toBe(push?.scope.traversalId);
            const moves = item.inputs("pipeline.recordTransition.v1") as TransitionRecordRequest[];
            expect(moves.some((move) => move.toState === "failed")).toBe(false);
          },
        );
      },
    );
  }

  // Why: a busy host says nothing about the change, and an owner can pause at any time. Neither may cost the ticket or
  // bring back the one approval for everything.
  it("a busy host and a pause during the planning only delay the publication and the merge", async () => {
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
    it(`a base that moved ${waits ? "during the wait for checks" : "before the merge"} publishes the joined change`, async () => {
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
  it("a change that goes back after a red check is published again before the next merge", async () => {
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
      for (let n = 0; n < 4; n += 1) {
        await approve(item, `publish-1${"-next".repeat(n)}`);
        if (n === 1) {
          await item.until("scheduled check return", (state) => !!state.roundRetry);
          await item.sleep("1 minute");
        }
      }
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
