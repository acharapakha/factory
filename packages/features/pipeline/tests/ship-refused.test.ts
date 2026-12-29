// What never ships or never counts as delivered.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { ApplicationFailure } from "@temporalio/workflow";
import type { WorkItemResult } from "../src/workflows/index.ts";
import { approvalPending } from "./code-host.ts";
import type { Fakes } from "./contract-checks.ts";
import { ACCEPTED, Lab, SHIP, shipPlan, stage, targetOf, task } from "./harness.ts";

describe("replaying histories that ended before same-item rounds", () => {
  let lab: Lab;
  beforeEach(async () => {
    lab = await Lab.legacy();
  });
  afterEach(() => lab.env.teardown());

  const stagePlans = { build: stage(task("t1")), ship: SHIP };

  // Why: a no, or no answer in time, must end the item without anything having left the factory.
  for (const [state, reason] of [
    ["denied", "rejected"],
    ["expired", "approval_expired"],
  ] as const) {
    it(`an approval that is ${state} ships nothing`, async () => {
      await lab.item({ stagePlans }, {}, async (item) => {
        await item.until("approval pending", approvalPending);
        await item.resolveApproval(state);
        await item.resolveApproval("approved");
        const { item: end, lastEscalation } = await item.result();
        expect([end.tag, lastEscalation]).toStrictEqual(["failed", reason]);
        expect(item.inputs("effect.dispatch.v1").length).toBe(0);
      });
    });
  }

  // Why: a plan that is refused or cannot be carried out must stop the item before anything is proposed.
  const badPlans: readonly {
    name: string;
    plan: NonNullable<Fakes["gate.planShip.v1"]>;
    reason: NonNullable<WorkItemResult["lastEscalation"]>;
  }[] = [
    {
      name: "is refused",
      plan: () => Promise.reject(ApplicationFailure.nonRetryable("no", "access_denied")),
      reason: "ship_not_planned",
    },
    {
      name: "has an effect the type does not permit",
      plan: async (request) => {
        const { proposal, mergeStepId } = shipPlan(request);
        return { proposal: { ...proposal, effectClass: "deploy" }, mergeStepId };
      },
      reason: "ship_plan_effect_not_permitted",
    },
  ];
  for (const { name, plan, reason } of badPlans) {
    it(`a plan that ${name} stops the item`, async () => {
      await lab.item({ stagePlans }, { "gate.planShip.v1": plan }, async (item) => {
        const { item: end, lastEscalation } = await item.result();
        expect([end.tag, lastEscalation]).toStrictEqual(["failed", reason]);
        expect(item.inputs("effect.propose.v1").length).toBe(0);
      });
    });
  }

  // Why: each piece of proof is needed. Without any one of them the item must fail with its reason, not deliver.
  const missing: readonly { name: string; fakes: Fakes; reason: NonNullable<WorkItemResult["lastEscalation"]> }[] = [
    {
      name: "the gate passes without an owner",
      fakes: { "gate.assess.v1": async () => ({ variant: "passed", assessmentRef: "assess-1" }) as const },
      reason: "no_approval",
    },
    {
      name: "the host refuses the push lease",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "denied",
          recoveryRef: "operation_refused:stale_lease",
          observationRefs: [],
        }),
      },
      reason: "operation_refused:stale_lease",
    },
    {
      name: "the broker denies the dispatch",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "denied",
          observationRefs: [],
        }),
      },
      reason: "operation_refused",
    },
    {
      name: "a step before the merge can never be sent",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "proposed",
          observationRefs: [],
        }),
      },
      reason: "ci_wait_exhausted",
    },
    {
      name: "the broker never answers",
      fakes: { "effect.dispatch.v1": async () => Promise.reject(new Error("connection lost")) },
      reason: "dispatch_unanswered",
    },
    {
      name: "the broker refuses the call",
      fakes: {
        "effect.dispatch.v1": async () => Promise.reject(ApplicationFailure.create({ type: "access_denied" })),
      },
      reason: "dispatch_access_denied",
    },
    {
      name: "the probe finds something else",
      fakes: {
        "effect.probe.v1": async () =>
          ({ variant: "present_conflicting", targetRef: targetOf("push"), differenceRef: "diff-1" }) as const,
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the probe proves another target",
      fakes: {
        "effect.probe.v1": async () => ({ variant: "present_matching", targetRef: "tgt-2", evidenceRef: "ev-1" }),
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the reconciliation is of another step",
      fakes: {
        "effect.dispatch.v1": async ({ operationId, stepId }) => ({
          operationId,
          stepId,
          receiptState: "uncertain",
          observationRefs: [],
        }),
        "effect.reconcile.v1": async ({ operationId }) => ({
          operationId,
          stepId: "other",
          receiptState: "verified",
          observationRefs: [],
          completionEvidenceRef: "ev-probe",
        }),
      },
      reason: "operation_needs_owner",
    },
    {
      name: "the acceptance is not stored",
      fakes: {
        // An answer that breaks its contract is a failed call.
        "gate.recordAccepted.v1": async () => ({}) as never,
      },
      reason: "acceptance_not_recorded",
    },
    {
      name: "the stored acceptance is of another approval",
      fakes: {
        "gate.recordAccepted.v1": async () => ({ ...ACCEPTED, integrityDecisionRef: "appr-0" }),
      },
      reason: "acceptance_not_recorded",
    },
  ];
  for (const { name, fakes, reason } of missing) {
    it(`does not deliver when ${name}`, async () => {
      await lab.item({ stagePlans }, fakes, async (item) => {
        if (reason !== "no_approval") {
          await item.until("approval pending", approvalPending);
          await item.resolveApproval("approved");
        }
        const { item: end, lastEscalation } = await item.result();
        expect(end.tag).toBe("failed");
        expect(lastEscalation).toBe(reason);
        // A step nobody knows to be sent is not probed, and its request keeps its attempt ID.
        if (reason.startsWith("dispatch_")) expect(item.inputs("effect.probe.v1").length).toBe(0);
        const asks = item.inputs("effect.dispatch.v1");
        if (reason === "dispatch_unanswered") expect(asks).toStrictEqual(Array(125).fill(asks[0]));
        if (reason === "dispatch_access_denied") expect(asks.length).toBe(1);
      });
    });
  }
});
