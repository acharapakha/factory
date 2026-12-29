import { expect } from "bun:test";
import type { WorkItemSnapshot } from "../src/workflows/index.ts";
import type { Fakes } from "./contract-checks.ts";
import { approvalScope, type Item, revisionOf, shipPlan, stepDigest, targetOf } from "./harness.ts";

export const approvalPending = (state: WorkItemSnapshot) => state.approval?.state === "pending";

/**
 * A repository with its broker and gate. A test commits to it and moves its base; `ci` is what each ask for the
 * merge finds, the last one for good. An attempt has one answer, `lose` drops that many answers of a step.
 */
export const codeHost = (
  ci: readonly ("pending" | "green" | "red" | "refused")[],
  lose: Record<string, number> = {},
) => {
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
    if (check === "refused") return "denied";
    if (check === "red") denied.set(operationKey, "ci_failed");
    return check === "pending" ? "proposed" : check === "red" ? "denied" : "observed";
  };
  const probe: NonNullable<Fakes["effect.settleRound.v1"]> = async ({ stepId }) => {
    probes += 1;
    if (!host.sent.some((sent) => sent.endsWith(` ${stepId}`))) expect.unreachable("only a sent step is probed");
    return { variant: "present_matching", targetRef: targetOf(stepId), evidenceRef: `ev-${probes}` };
  };
  const fakes: Fakes = {
    "gate.planShip.v1": async (request) => shipPlan(request, plannedOn()),
    "approval.request.v1": async (request) => {
      if (!(request.variant === "open")) expect.unreachable();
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
      const red = stepId === "merge" && receiptState === "denied" && denied.get(operationKey) === "ci_failed";
      return { operationId, stepId, receiptState, observationRefs: [], ...(red && { recoveryRef: "ci_failed" }) };
    },
    "effect.probe.v1": probe,
    "effect.settleRound.v1": probe,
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

/** A target branch that moves each time the owner said yes, or before they are asked, until `moves` are used up. */
export const restless = (moves: number, found: "gate" | "broker", answer?: Fakes["gate.joinBase.v1"]) => {
  const { host, fakes } = codeHost(["green"]);
  const { "effect.dispatch.v1": dispatch, "gate.assess.v1": assess } = fakes;
  if (!(dispatch && assess)) expect.unreachable();
  const main = { moves };
  /** Whether the branch moved on from under this operation. */
  const moved = () => {
    main.moves -= 1;
    return main.moves >= 0;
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
        return {
          variant: "joined",
          headRevision: revisionOf(`op-key-${host.head}.${host.base}`),
          baseRevision: host.base < 10 ? `${host.base}`.repeat(40) : `${host.base}`.padStart(40, "0"),
        };
      }),
  };
  return { host, main, fakes: all };
};

export const approve = async (item: Item, approvalId: string) => {
  await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
  const { approval } = await item.state();
  if (!approval) expect.unreachable();
  await item.resolveApproval("approved", { approvalId, scopeDigest: approval.scopeDigest });
};

/** Sends the change of this approval back. The agent goes on from its own commit, so main has moved for it again. */
export const sendBack = async (
  item: Item,
  { host, main }: ReturnType<typeof restless>,
  approvalId: string,
  moves: number,
) => {
  await item.until(`${approvalId} pending`, (s) => approvalPending(s) && s.approval?.approvalId === approvalId);
  const { approval } = await item.state();
  if (!approval) expect.unreachable();
  host.head += 1;
  host.base = 1;
  main.moves = moves;
  await item.resolveApproval("denied", { approvalId, scopeDigest: approval.scopeDigest, sentBack: true });
};

/** Withdraws the item's approvals from the one with this number to the last, each as soon as it is asked for. */
export const withdraw = async (item: Item, from: number, last: number) => {
  for (let n = from; n <= last; n += 1) {
    const { approval } = await item.until(`approval ${n}`, (s) => approvalPending(s) && s.usedApprovals.length === n);
    if (!approval) expect.unreachable();
    const { approvalId, scopeDigest } = approval;
    await item.resolveApproval("voided", { approvalId, scopeDigest, voidCause: "revoked" });
  }
};
