import assert from "node:assert/strict";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { approvalScope, type Item, shipPlan, stepDigest, targetOf } from "./harness.ts";

export const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";

/**
 * A repository with its broker and gate. A test commits to it and moves its base; `ci` is what each ask for the
 * merge finds, the last one for good. An attempt has one answer, `lose` drops that many answers of a step.
 */
export const codeHost = (ci: readonly ("pending" | "green" | "red")[], lose: Record<string, number> = {}) => {
  const host = { head: 1, base: 1, sent: [] as string[], checks: [...ci], lose };
  const answers = new Map<string, "observed" | "proposed" | "denied">();
  const approvals = new Map<string, string>();
  const denied = new Map<string, "ci_failed" | "head_moved">();
  let probes = 0;
  const plannedOn = () => (host.base === 1 ? `${host.head}` : `${host.head}.${host.base}`);
  const merge = (operationKey: string) => {
    if (operationKey !== `op-key-${plannedOn()}`) {
      denied.set(operationKey, "head_moved");
      return "denied";
    }
    const check = host.checks.length > 1 ? host.checks.shift() : host.checks[0];
    if (check === "red") denied.set(operationKey, "ci_failed");
    return check === "pending" ? "proposed" : check === "red" ? "denied" : "observed";
  };
  const fakes: Fakes = {
    "gate.planShip.v1": async (request) => shipPlan(request, plannedOn()),
    "approval.request.v1": async (request) => {
      assert.ok(request.variant === "open");
      const { approvalId, scopeDigest, steps } = request.approvalScope;
      approvals.set(approvalId, steps[0]?.operationKey ?? "");
      return { approvalId, scopeDigest, state: "pending" };
    },
    "effect.dispatch.v1": async ({ operationId, operationKey, stepId, dispatchAttemptId, approval }) => {
      let receiptState = answers.get(dispatchAttemptId);
      if (receiptState === undefined) {
        const covered = approval?.stepScopeDigest === stepDigest(stepId, operationKey);
        if (!approval || !covered || approvals.get(approval.approvalId) !== operationKey) receiptState = "denied";
        else receiptState = stepId === "merge" ? merge(operationKey) : "observed";
        if (receiptState === "observed") host.sent.push(`${operationKey} ${stepId}`);
        answers.set(dispatchAttemptId, receiptState);
      }
      if ((host.lose[stepId] ?? 0) > 0) {
        host.lose[stepId] = (host.lose[stepId] ?? 0) - 1;
        throw new Error("connection lost");
      }
      return { operationId, stepId, receiptState, observationRefs: [] };
    },
    "effect.probe.v1": async ({ stepId }) => {
      probes += 1;
      assert.ok(
        host.sent.some((sent) => sent.endsWith(` ${stepId}`)),
        "only a sent step is probed",
      );
      return { variant: "present_matching", targetRef: targetOf(stepId), evidenceRef: `ev-${probes}` };
    },
    "gate.assess.v1": async ({ operationKey, previousApprovalId }) => {
      const assessmentRef = `assess-${operationKey}`;
      const reasonCode = denied.get(operationKey);
      if (reasonCode !== undefined) return { variant: "failed", assessmentRef, reasonCode } as const;
      const approvalId = previousApprovalId ? `${previousApprovalId}-next` : operationKey.replace("op-key", "appr");
      const scope = approvalScope(approvalId, undefined, operationKey);
      return { variant: "owner_required", assessmentRef, reasons: ["evidence_missing"], approvalScope: scope };
    },
  };
  return { host, fakes };
};

export const approve = async (item: Item, approvalId: string) => {
  await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
  const { approval } = await item.state();
  assert.ok(approval);
  await item.resolveApproval("approved", { approvalId, scopeDigest: approval.scopeDigest });
};
