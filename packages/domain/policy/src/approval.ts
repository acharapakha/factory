// The approval of one or more effect step scopes as typed code. The table is generated from
// machines/approval.machine.json; this file holds each state's data, each guard's condition and what
// each transition emits.

import type { ApprovalScope, Digest } from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-contracts/kernel";
import { checkedRules } from "./critical.ts";
import { type Builder, bind } from "./machine.ts";
import {
  type ApprovalGuard,
  type ApprovalTransitionId,
  approvalStep,
  type EventOf,
  type FromOf,
  type ToOf,
} from "./machines/approval.generated.ts";
import { type InvocationRow, matchStepScope, type StepFacts } from "./step-scope.ts";

/** What closed an approval without consent or use. */
export type VoidCause = "digest_changed" | "target_changed" | "policy_tightened" | "revoked" | "item_cancelled";

export type ApprovalState =
  | { readonly tag: "pending"; readonly scope: ApprovalScope }
  | { readonly tag: "approved"; readonly scope: ApprovalScope }
  | { readonly tag: "denied"; readonly scope: ApprovalScope }
  | { readonly tag: "expired"; readonly scope: ApprovalScope }
  | { readonly tag: "voided"; readonly scope: ApprovalScope; readonly cause: VoidCause }
  | { readonly tag: "consumed"; readonly scope: ApprovalScope };

/**
 * Who answered, as trusted code resolved it: `eligible` is an eligible approver for this approval (never
 * a model that read the content, never the validator); `stepUpVerified` is a step-up bound to this
 * approval's digest, which a T3 approval needs.
 */
export interface Approver {
  readonly eligible: boolean;
  readonly stepUpVerified: boolean;
}

export type ApprovalEvent =
  /** `expectedDigest`: the scope digest the approver saw. */
  | { readonly type: "approve"; readonly expectedDigest: Digest; readonly approver: Approver }
  /** A program that the owner lets approve. Trusted code supplies the current rules separately from the answer. */
  | {
      readonly type: "approve_without_owner";
      readonly expectedDigest: Digest;
      readonly nothingCritical: boolean;
      readonly review?: { readonly rules: readonly string[]; readonly checked: readonly string[] };
    }
  | { readonly type: "deny" }
  | { readonly type: "ttl_elapsed" }
  | { readonly type: "digest_changed" }
  | { readonly type: "target_changed" }
  | { readonly type: "policy_tightened" }
  | { readonly type: "revoked" }
  | { readonly type: "item_cancelled" }
  /** `rows`: this approval's invocation rows after the consumption, as the broker stored them. */
  | { readonly type: "step_consumed"; readonly rows: readonly InvocationRow[] };

/** The event every authorization waiting on this approval receives. */
export type ApprovalEffect = {
  readonly kind: "notify_authorizations";
  readonly approvalId: string;
  readonly event: "approved" | "approval_denied" | "approval_expired" | "approval_voided";
};

/**
 * Why an event was refused:
 * - `late_answer`: an answer to a closed approval, to be recorded as evidence and applied to nothing;
 * - `digest_mismatch`: the approver saw another scope digest;
 * - `ineligible_approver`: the approver may not answer this approval, for example a program with outstanding checks;
 * - `step_up_required`: a T3 approval answered without a verified step-up;
 * - `invalid_transition`: the state does not accept the event (a gate has no expiry).
 */
export type ApprovalRejection =
  "late_answer" | "digest_mismatch" | "ineligible_approver" | "step_up_required" | "invalid_transition";

type Id = ApprovalTransitionId;
type Build<K extends Id> = Builder<ApprovalState, ApprovalEvent, ApprovalEffect, FromOf<K>, EventOf<K>, ToOf<K>>;
type Approve = Extract<ApprovalEvent, { readonly type: "approve" }>;

/** The first reason an answer cannot approve, or null when it can. */
function approveRefusal(scope: ApprovalScope, e: Approve): Exclude<ApprovalRejection, "late_answer"> | null {
  if (e.expectedDigest !== scope.scopeDigest) return "digest_mismatch";
  if (e.approver.eligible !== true) return "ineligible_approver";
  if (
    scope.riskTier !== "T0" &&
    scope.riskTier !== "T1" &&
    scope.riskTier !== "T2" &&
    e.approver.stepUpVerified !== true
  )
    return "step_up_required";
  return null;
}

/** The same for a program. It never answers what a run waits for, and never has the owner's code. */
function withoutOwnerRefusal(
  scope: ApprovalScope,
  e: Extract<ApprovalEvent, { readonly type: "approve_without_owner" }>,
): "digest_mismatch" | "ineligible_approver" | null {
  if (e.expectedDigest !== scope.scopeDigest) return "digest_mismatch";
  if (scope.kind !== "gate") return "ineligible_approver";
  const allowed =
    e.review === undefined
      ? e.nothingCritical === true
      : e.nothingCritical === false && checkedRules(e.review?.rules, e.review?.checked);
  return allowed ? null : "ineligible_approver";
}

/** True while some step scope has fewer consumed invocations than its limit; reserved ones do not count. */
function scopesRemain(scope: ApprovalScope, rows: readonly InvocationRow[]): boolean {
  return scope.steps.some(
    (entry) =>
      rows.filter(
        (r) =>
          r.approvalId === scope.approvalId && r.stepScopeDigest === entry.stepScopeDigest && r.state === "consumed",
      ).length < entry.maximumInvocations,
  );
}

const guards: Readonly<Record<ApprovalGuard, (state: ApprovalState, event: ApprovalEvent) => boolean>> = {
  eligible_approver_with_step_up: (s, e) => e.type === "approve" && approveRefusal(s.scope, e) === null,
  gate_with_no_outstanding_rules: (s, e) =>
    e.type === "approve_without_owner" && withoutOwnerRefusal(s.scope, e) === null,
  kind_action: (s) => s.scope.kind === "action",
  scopes_remain: (s, e) => e.type === "step_consumed" && scopesRemain(s.scope, e.rows),
};

const notify = (scope: ApprovalScope, event: ApprovalEffect["event"]): readonly ApprovalEffect[] => [
  { kind: "notify_authorizations", approvalId: scope.approvalId, event },
];

const voided =
  (cause: VoidCause) =>
  ({ scope }: { readonly scope: ApprovalScope }) => ({
    state: { tag: "voided", scope, cause } as const,
    effects: notify(scope, "approval_voided"),
  });

const build: { readonly [K in Id]: Build<K> } = {
  "pending.approve.approved": ({ scope }) => ({
    state: { tag: "approved", scope },
    effects: notify(scope, "approved"),
  }),
  "pending.approve_without_owner.approved": ({ scope }) => ({
    state: { tag: "approved", scope },
    effects: notify(scope, "approved"),
  }),
  "pending.deny.denied": ({ scope }) => ({
    state: { tag: "denied", scope },
    effects: notify(scope, "approval_denied"),
  }),
  "pending.ttl_elapsed.expired": ({ scope }) => ({
    state: { tag: "expired", scope },
    effects: notify(scope, "approval_expired"),
  }),
  "pending.target_changed.voided": voided("target_changed"),
  "pending.digest_changed.voided": voided("digest_changed"),
  "pending.policy_tightened.voided": voided("policy_tightened"),
  "pending.revoked.voided": voided("revoked"),
  "pending.item_cancelled.voided": voided("item_cancelled"),
  "approved.step_consumed.approved": (s) => ({ state: s, effects: [] }),
  "approved.step_consumed.consumed": ({ scope }) => ({ state: { tag: "consumed", scope }, effects: [] }),
  "approved.digest_changed.voided": voided("digest_changed"),
  "approved.target_changed.voided": voided("target_changed"),
  "approved.revoked.voided": voided("revoked"),
  "approved.item_cancelled.voided": voided("item_cancelled"),
  "approved.policy_tightened.voided": voided("policy_tightened"),
};

const fire = bind(approvalStep, guards, build);

/** A new approval, waiting for its answer. The scope is fixed here and never changes. */
export function openApproval(scope: ApprovalScope): ApprovalState {
  return { tag: "pending", scope };
}

function refusalOf(state: ApprovalState, event: ApprovalEvent): ApprovalRejection | null {
  if (state.tag !== "pending") return null;
  if (event.type === "approve") return approveRefusal(state.scope, event);
  return event.type === "approve_without_owner" ? withoutOwnerRefusal(state.scope, event) : null;
}

/** The approval machine. A refused event names why; an answer to a closed approval is a late answer. */
export const approval: Transition<ApprovalState, ApprovalEvent, ApprovalEffect, ApprovalRejection> = (state, event) => {
  const next = fire(state, event);
  if (next !== null) return ok(next);
  const answer = event.type === "approve" || event.type === "approve_without_owner" || event.type === "deny";
  const closed = state.tag !== "pending" && state.tag !== "approved";
  const rejected = answer && closed ? "late_answer" : (refusalOf(state, event) ?? "invalid_transition");
  return err({ rejected, state, event });
};

/**
 * Whether `approval` may authorize `step` now: it is `approved`, one of its entries is exactly this
 * step, and that entry has an invocation left. This is the final check's `approvalValid`.
 */
export function approvalValid(state: ApprovalState, step: StepFacts, rows: readonly InvocationRow[]): boolean {
  return state.tag === "approved" && matchStepScope(state.scope, step, rows).ok;
}
