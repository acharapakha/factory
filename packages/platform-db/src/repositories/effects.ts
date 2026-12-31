import { isDeepStrictEqual as same } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import type { ProjectContext } from "../bindings.ts";
import { StorageRefusal } from "../errors.ts";
import { type ApprovalState, lock } from "../statements/approvals.ts";
import * as sql from "../statements/effects.ts";
import type { Tx } from "../transaction.ts";
import { repository } from "./activity.ts";
import { saveApproval } from "./approvals.ts";
import { carriedApproval } from "./carried.ts";
import { type Reads, reads } from "./reads.ts";

interface Operation {
  operationId: string;
  proposal: C.EffectProposal;
  bindingDigest: C.Digest;
  plan: {
    tag: C.OperationState;
    operationKey: string;
    inputDigest: C.Digest;
    steps: readonly { stepKey: string; receipt: { tag: C.ReceiptState } }[];
  };
  steps: readonly { facts: C.StepScopeFacts }[];
  attempts: readonly { request: C.StepDispatchRequest; check?: C.FinalCheck }[];
  approvalId?: string;
  carriedAssessmentId?: string;
}
interface Grant {
  original?: C.ApprovalScope;
  republish?: boolean;
  state: ApprovalState;
  rows: sql.Invocation[];
  bindingDigest: C.Digest;
}
interface Draft<T> {
  readonly verifiedOwner?: C.ActorRef;
  operation: T | null;
  /** Reads on this transaction. Any other repository function would abort it. */
  readonly read: Reads;
  claim(proposal: C.EffectProposal): Promise<void>;
  lockApproval(id: string, stepScopeDigest?: C.Digest): Promise<Grant | null>;
  /** Whether another operation has a write out, or an update has begun. Those that ask take turns until they commit. */
  otherWrite(): Promise<boolean>;
}
function check(op: Operation, project: string, id: string) {
  const { plan, proposal, steps } = op;
  if (
    op.operationId !== id ||
    !C.validateEffectProposal(proposal) ||
    C.checkRules(proposal).length ||
    proposal.scope.projectId !== project ||
    !C.validateDigest(op.bindingDigest) ||
    !C.validateOperationState(plan.tag) ||
    plan.operationKey !== proposal.operationKey ||
    plan.inputDigest !== proposal.inputDigest ||
    steps.length !== proposal.steps.length ||
    plan.steps.length !== steps.length ||
    steps.some(
      ({ facts }, i) =>
        !C.validateStepScopeFacts(facts) ||
        C.checkRules(facts).length ||
        facts.operationKey !== proposal.operationKey ||
        facts.stepId !== proposal.steps[i]?.stepId ||
        !C.validateReceiptState(plan.steps.find((s) => s.stepKey === facts.stepId)?.receipt.tag),
    ) ||
    new Set(op.attempts.map((a) => a.request.dispatchAttemptId)).size !== op.attempts.length
  )
    throw invalid("effect snapshot");
}

const invalid = (detail: string) => new StorageRefusal("invalid_request", detail);

async function flushGrant(tx: Tx, op: Operation, prior: Operation, before: Grant, after: Grant) {
  const { scope } = before.state;
  const { approvalId } = scope;
  if (
    !same(scope, after.state.scope) ||
    before.bindingDigest !== after.bindingDigest ||
    before.rows.some((old) => !after.rows.some((row) => row.stepScopeDigest === old.stepScopeDigest)) ||
    new Set(after.rows.map((row) => row.stepScopeDigest)).size !== after.rows.length
  )
    throw invalid("approval update");
  for (const row of after.rows) {
    const old = before.rows.find((r) => r.stepScopeDigest === row.stepScopeDigest);
    if (same(old, row)) continue;
    const entry = scope.steps.find((s) => s.stepScopeDigest === row.stepScopeDigest);
    if (!entry || row.approvalId !== approvalId) throw new StorageRefusal("scope_mismatch");
    const { stepId, operationKey } = entry;
    const attempt = op.attempts.findLast(
      ({ request, check }) =>
        request.stepId === stepId &&
        request.approval?.approvalId === approvalId &&
        request.approval.stepScopeDigest === row.stepScopeDigest &&
        check?.result === "allowed",
    );
    if (
      !attempt ||
      !C.validateStepDispatchRequest(attempt.request) ||
      attempt.request.operationId !== op.operationId ||
      attempt.request.operationKey !== operationKey ||
      !same(attempt.request.scope, op.proposal.scope)
    )
      throw invalid("dispatch attempt");
    const ref = attempt.request.dispatchAttemptId;
    if (row.state === "reserved") {
      const c = attempt.check;
      if (
        !C.validateFinalCheck(c) ||
        C.checkRules(c).length ||
        c.operationId !== op.operationId ||
        c.stepId !== stepId ||
        c.operationKey !== operationKey ||
        c.approvalId !== approvalId ||
        op.bindingDigest !== before.bindingDigest ||
        prior.attempts.some((a) => a.request.dispatchAttemptId === ref)
      )
        throw invalid("reservation");
    }
    if (!(await tx.query(sql.invoke, approvalId, row.stepScopeDigest, op.operationId, stepId, row.state, ref))[0])
      throw new StorageRefusal("invocation_conflict");
  }
  if (!same(before.state, after.state)) {
    if (after.state.tag !== "voided" && after.state.tag !== "consumed") throw invalid("broker decision");
    await saveApproval(tx, op.proposal.scope.projectId, { ...after.state, scope: before.original ?? scope });
  }
}

// The broker supplies a decoder for its private plan, snapshots and attempt evidence.
export function effectTransaction<T extends Operation, R>(
  ctx: ProjectContext,
  id: string,
  decode: (body: unknown) => T,
  work: (draft: Draft<T>) => Promise<R>,
): Promise<R> {
  const project = ctx.projectId;
  if (!C.validateId(id)) throw invalid("operation");
  const { run, owner, ownerChannel, actor, updateBegun } = repository(ctx);
  return run(async (tx) => {
    await tx.query(sql.serialize, project, id);
    const [stored] = await tx.query(sql.read, id, null);
    const prior = stored ? decode(stored.body) : null;
    if (prior && stored) {
      check(prior, project, id);
      if (
        !same(prior.proposal, stored.proposal) ||
        prior.plan.tag !== stored.state ||
        prior.bindingDigest !== stored.bindingDigest ||
        !same(
          prior.steps.map((s) => s.facts),
          stored.steps,
        )
      )
        throw invalid("inconsistent operation");
    }
    let claimed: C.EffectProposal | undefined;
    let locked: { before: Grant; after: Grant; assessmentId?: string } | undefined;
    let requested: string | undefined;
    const draft: Draft<T> = {
      ...(owner && ownerChannel && { verifiedOwner: actor }),
      operation: structuredClone(prior),
      read: reads(tx, project),
      async claim(proposal) {
        if (claimed || proposal.scope.projectId !== project) throw invalid("command claim");
        claimed = structuredClone(proposal);
      },
      async lockApproval(approvalId, stepScopeDigest) {
        if (requested !== undefined) {
          if (requested !== approvalId) throw new StorageRefusal("lock_order", "a second approval");
          return locked?.after ?? null;
        }
        requested = approvalId;
        const [a] = await tx.query(lock, approvalId);
        if (!a || !prior || !stored || a.waiter.itemId !== prior.proposal.scope.itemId) return null;
        const direct = a.state.scope.steps.every((s) => s.operationKey === prior.proposal.operationKey);
        const carried = direct ? null : await carriedApproval(draft.read, a, stored, stepScopeDigest);
        if (!direct && !carried) return null;
        await tx.query(sql.lockSteps, id);
        const rows = await tx.query(sql.invocations, approvalId);
        const before: Grant = { state: a.state, rows: [...rows], bindingDigest: a.bindingDigest };
        if (carried) {
          before.original = a.state.scope;
          before.republish = carried.republish;
          before.state = { ...a.state, scope: carried.scope };
          before.bindingDigest = carried.bindingDigest;
        }
        locked = {
          before,
          after: structuredClone(before),
          ...(carried && { assessmentId: carried.assessment.assessmentId }),
        };
        return locked.after;
      },
      async otherWrite() {
        await tx.query(sql.serialize, project, "write");
        return updateBegun() || (await tx.query(sql.otherWrite, id)).length > 0;
      },
    };
    const result = await work(draft);
    const op = structuredClone(draft.operation);
    if (!op) {
      if (prior || claimed) throw invalid("missing operation");
      return result;
    }
    check(op, project, id);
    const { proposal, plan, steps } = op;
    if (
      (!prior && !claimed) ||
      (prior && !claimed && prior.proposal.commandId !== proposal.commandId) ||
      (claimed && !same(claimed, proposal)) ||
      (prior && !same({ ...prior.proposal, commandId: proposal.commandId }, proposal))
    )
      throw new StorageRefusal("IDEMPOTENCY_CONFLICT");
    if (
      prior &&
      prior.plan.tag !== "planned" &&
      (!same(prior.steps, steps) || prior.bindingDigest !== op.bindingDigest)
    )
      throw new StorageRefusal("operation_already_started");
    if (prior?.attempts.some((a, i) => !same(a.request, op.attempts[i]?.request)))
      throw invalid("lost attempt evidence");
    if (op.carriedAssessmentId !== prior?.carriedAssessmentId) throw invalid("changed carried assessment");
    if (locked?.assessmentId && op.approvalId === locked.before.state.scope.approvalId)
      op.carriedAssessmentId = locked.assessmentId;
    if (prior && !claimed && !locked && same(prior, op)) return result;
    if (!locked) await tx.query(sql.lockSteps, id);
    if (
      !(
        await tx.query(
          sql.save,
          project,
          id,
          proposal.operationKey,
          proposal.inputDigest,
          JSON.stringify(proposal),
          plan.tag,
          op.bindingDigest,
          JSON.stringify(op),
        )
      )[0]
    )
      throw new StorageRefusal("IDEMPOTENCY_CONFLICT");
    if (
      claimed &&
      !(await tx.query(sql.claim, project, claimed.commandId, id))[0] &&
      !(await tx.query(sql.claimed, claimed.commandId, id))[0]
    )
      throw new StorageRefusal("IDEMPOTENCY_CONFLICT");
    for (const [i, { facts }] of steps.entries()) {
      const receipt = plan.steps.find((s) => s.stepKey === facts.stepId)?.receipt;
      if (!receipt) throw invalid("missing receipt");
      const previous = prior?.plan.steps.find((s) => s.stepKey === facts.stepId)?.receipt;
      if (receipt.tag === "dispatching" && previous?.tag !== "dispatching") {
        const entry = locked?.before.state.scope.steps.find(
          (s) => s.operationKey === proposal.operationKey && s.stepId === facts.stepId,
        );
        if (
          !entry ||
          !locked ||
          locked.before.state.scope.approvalId !== op.approvalId ||
          !locked.after.rows.some((r) => r.stepScopeDigest === entry.stepScopeDigest && r.state === "reserved") ||
          locked.before.rows.some((r) => r.stepScopeDigest === entry.stepScopeDigest && r.state !== "released")
        )
          throw invalid("missing fresh reservation");
      }
      await tx.query(sql.saveStep, project, id, facts.stepId, i, JSON.stringify(facts), JSON.stringify(receipt));
    }
    if (locked && prior) await flushGrant(tx, op, prior, locked.before, locked.after);
    return result;
  });
}
