// The authorization of one effect request as typed code. The table (which event moves which state
// where, and in which order guards are tried) is generated from machines/authorization.machine.json;
// this file holds each state's data, each guard's condition and what each transition emits.

import type { ApprovalScope, Digest, FinalCheck } from "@acharapakha/factory-contracts";
import { err, ok, type Transition } from "@acharapakha/factory-kernel";
import { type Builder, bind } from "./machine.ts";
import {
  type AuthorizationGuard,
  type AuthorizationTransitionId,
  authorizationStep,
  type EventOf,
  type FromOf,
  type ToOf,
} from "./machines/authorization.generated.ts";
import { type InvocationRow, isScopeOf, matchStepScope, type StepFacts } from "./step-scope.ts";

/** The invocation record an approved step draws on: (approvalId, stepScopeDigest). */
export interface InvocationKey {
  readonly approvalId: string;
  readonly stepScopeDigest: Digest;
}

/** Why a request was turned away before evaluation. */
export type RejectionReason = "unauthenticated" | "attempt_superseded";

/**
 * Why a request ended denied:
 * - `hard_deny`, `acl_deny`: refused at evaluation, with no prompt;
 * - `no_approver`: a floor applies and no eligible approver is configured;
 * - `undecidable`: no decision rule held (fails closed);
 * - `check_failed`: a deterministic check failed for good (`check` names it);
 * - `digest_changed`, `scope_mismatch`: the approval does not cover this exact step;
 * - `at_limit`: the approval's entry for this step has no invocation left;
 * - `approval_denied`, `approval_expired`, `approval_voided`: the approval closed without consent;
 * - `final_check_denied`: any failed final check except an unmet condition alone;
 * - `condition_unmet`: only a declared condition of the step scope failed; the approval stands.
 */
export type DenialReason =
  | { readonly reason: "hard_deny" | "acl_deny" | "no_approver" | "undecidable" }
  | { readonly reason: "check_failed"; readonly check: string }
  | { readonly reason: "digest_changed" | "scope_mismatch" | "at_limit" }
  | { readonly reason: "approval_denied" | "approval_expired" | "approval_voided" }
  | { readonly reason: "final_check_denied" | "condition_unmet" };

interface Evaluated {
  readonly step: StepFacts;
  /** The policy revision the request was evaluated against: the current one at `evaluate`. */
  readonly policyRevision: string;
}

/** Past an approval, the invocation record the step draws on; absent when no approval was needed. */
interface Cleared extends Evaluated {
  readonly invocation?: InvocationKey;
}

export type AuthorizationState =
  | { readonly tag: "received"; readonly step: StepFacts }
  | { readonly tag: "rejected"; readonly step: StepFacts; readonly reason: RejectionReason }
  | { readonly tag: "identified"; readonly step: StepFacts }
  | ({ readonly tag: "evaluated" } & Evaluated)
  | ({ readonly tag: "det_checking" } & Evaluated)
  | ({ readonly tag: "approval_pending" } & Evaluated)
  | ({ readonly tag: "allowed" } & Cleared)
  | ({ readonly tag: "rechecking" } & Cleared)
  | ({ readonly tag: "authorized" } & Cleared)
  | ({ readonly tag: "consumed" } & Cleared)
  | { readonly tag: "denied"; readonly step: StepFacts; readonly denial: DenialReason };

/** What evaluation found about the identity of the caller. */
export type IdentityCheck = "valid" | "invalid_token" | "fence_stale" | "project_mismatch";

/**
 * What the matrices and the tier require of a request, computed by the caller under the current policy:
 * `need` is the cell's handling; `floor` is true when a confidentiality or integrity floor applies, which
 * always needs a human approval; `approverConfigured` is whether an eligible approver exists.
 */
export interface Requirement {
  readonly need: "none" | "deterministic" | "approval";
  readonly floor: boolean;
  readonly approverConfigured: boolean;
}

export type AuthorizationEvent =
  | { readonly type: "request"; readonly identity: IdentityCheck }
  | { readonly type: "evaluate"; readonly access: "allow" | "hard_deny" | "acl_deny"; readonly policyRevision: string }
  | ({ readonly type: "decide" } & Requirement)
  | { readonly type: "checks_pass" }
  | { readonly type: "checks_fail_reviewable"; readonly check: string }
  | { readonly type: "checks_fail_final"; readonly check: string }
  /**
   * The approval reached `approved`. `approval` is its whole scope and `rows` its invocation rows: the
   * step is allowed only through an entry of that approval that is exactly this step and still free.
   */
  | { readonly type: "approved"; readonly approval: ApprovalScope; readonly rows: readonly InvocationRow[] }
  | { readonly type: "approval_denied" }
  | { readonly type: "approval_expired" }
  | { readonly type: "approval_voided" }
  | { readonly type: "dispatch_requested" }
  | { readonly type: "final_check_allowed" }
  /** `policyRevision`: the current revision, which the request is evaluated against again. */
  | { readonly type: "final_check_reassessment_required"; readonly policyRevision: string }
  | { readonly type: "final_check_denied" }
  | { readonly type: "final_check_condition_unmet" }
  /** `reserved`: the attempt reached `dispatch.started` and so reserved an invocation, now given back. */
  | { readonly type: "dispatch_ended_without_effect"; readonly reserved: boolean }
  | { readonly type: "effect_observed" };

/** The events a final check sends; build them only with `finalCheckEvent`. */
export type FinalCheckEvent = Extract<AuthorizationEvent, { readonly type: FinalCheckEventType }>;

export type FinalCheckEventType =
  "final_check_allowed" | "final_check_reassessment_required" | "final_check_denied" | "final_check_condition_unmet";

/** What the caller does after a transition; the domain does none of it. */
export type AuthorizationEffect =
  | { readonly kind: "rejected"; readonly reason: RejectionReason }
  | { readonly kind: "denied"; readonly denial: DenialReason }
  | { readonly kind: "record_decision"; readonly decision: "allowed" }
  | { readonly kind: "run_deterministic_checks" }
  | { readonly kind: "open_approval" }
  | { readonly kind: "run_final_check" }
  | { readonly kind: "hand_to_receipt" }
  | { readonly kind: "void_approval"; readonly approvalId: string }
  | { readonly kind: "release_invocation"; readonly invocation: InvocationKey }
  | { readonly kind: "consume_invocation"; readonly invocation: InvocationKey };

/** `invalid_transition`: the state does not accept the event. Every final state accepts none. */
export type AuthorizationRejection = "invalid_transition";

type Id = AuthorizationTransitionId;
type Build<K extends Id> = Builder<
  AuthorizationState,
  AuthorizationEvent,
  AuthorizationEffect,
  FromOf<K>,
  EventOf<K>,
  ToOf<K>
>;
type StateAt<T> = Extract<AuthorizationState, { readonly tag: T }>;
type Ev<T> = Extract<AuthorizationEvent, { readonly type: T }>;

const deny = (step: StepFacts, denial: DenialReason) => ({
  state: { tag: "denied", step, denial } as const,
  effects: [{ kind: "denied", denial }] as const,
});

const evaluated = (s: Evaluated): Evaluated => ({ step: s.step, policyRevision: s.policyRevision });

const cleared = (s: Cleared): Cleared =>
  s.invocation === undefined ? evaluated(s) : { ...evaluated(s), invocation: s.invocation };

/** The approval's free entry that is exactly this step, or why there is none. */
const covering = (s: StateAt<"approval_pending">, e: Ev<"approved">) => matchStepScope(e.approval, s.step, e.rows);

/** A floor always needs a human approval, so it bars both automatic routes. */
const guards: Readonly<Record<AuthorizationGuard, (state: AuthorizationState, event: AuthorizationEvent) => boolean>> =
  {
    identity_invalid_or_superseded: (_, e) => e.type === "request" && e.identity !== "valid",
    hard_deny_or_acl_deny: (_, e) => e.type === "evaluate" && e.access !== "allow",
    no_approval_needed: (_, e) => e.type === "decide" && e.need === "none" && !e.floor,
    deterministic_eligible: (_, e) => e.type === "decide" && e.need === "deterministic" && !e.floor,
    floor_no_approver: (_, e) => e.type === "decide" && e.floor && !e.approverConfigured,
    approval_needed: (_, e) => e.type === "decide" && (e.need === "approval" || e.floor) && e.approverConfigured,
    digest_unchanged: (s, e) => s.tag === "approval_pending" && e.type === "approved" && covering(s, e).ok,
  };

const build: { readonly [K in Id]: Build<K> } = {
  "received.request.rejected": ({ step }, { identity }) => {
    const reason: RejectionReason = identity === "fence_stale" ? "attempt_superseded" : "unauthenticated";
    return { state: { tag: "rejected", step, reason }, effects: [{ kind: "rejected", reason }] };
  },
  "received.request.identified": ({ step }) => ({ state: { tag: "identified", step }, effects: [] }),
  "identified.evaluate.denied": ({ step }, { access }) =>
    deny(step, { reason: access === "hard_deny" ? "hard_deny" : "acl_deny" }),
  "identified.evaluate.evaluated": ({ step }, { policyRevision }) => ({
    state: { tag: "evaluated", step, policyRevision },
    effects: [],
  }),
  "evaluated.decide.allowed": (s) => ({
    state: { tag: "allowed", ...evaluated(s) },
    effects: [{ kind: "record_decision", decision: "allowed" }],
  }),
  "evaluated.decide.det_checking": (s) => ({
    state: { tag: "det_checking", ...evaluated(s) },
    effects: [{ kind: "run_deterministic_checks" }],
  }),
  "evaluated.decide.denied.when_floor_no_approver": ({ step }) => deny(step, { reason: "no_approver" }),
  "evaluated.decide.approval_pending": (s) => ({
    state: { tag: "approval_pending", ...evaluated(s) },
    effects: [{ kind: "open_approval" }],
  }),
  "evaluated.decide.denied": ({ step }) => deny(step, { reason: "undecidable" }),
  "det_checking.checks_pass.allowed": (s) => ({
    state: { tag: "allowed", ...evaluated(s) },
    effects: [{ kind: "record_decision", decision: "allowed" }],
  }),
  "det_checking.checks_fail_reviewable.approval_pending": (s) => ({
    state: { tag: "approval_pending", ...evaluated(s) },
    effects: [{ kind: "open_approval" }],
  }),
  "det_checking.checks_fail_final.denied": ({ step }, { check }) => deny(step, { reason: "check_failed", check }),
  "approval_pending.approved.allowed": (s, e) => {
    const hit = covering(s, e);
    if (!hit.ok) throw new Error(`approved without a free entry for ${s.step.stepId}: ${hit.error}`);
    return {
      state: {
        tag: "allowed",
        ...evaluated(s),
        invocation: { approvalId: e.approval.approvalId, stepScopeDigest: hit.value.stepScopeDigest },
      },
      effects: [{ kind: "record_decision", decision: "allowed" }],
    };
  },
  "approval_pending.approved.denied": (s, e) => {
    const hit = covering(s, e);
    const sameStepOtherDigest = e.approval.steps.some((entry) =>
      isScopeOf({ ...entry, finalRepresentationDigest: s.step.finalRepresentationDigest }, s.step),
    );
    const reason =
      !hit.ok && hit.error === "at_limit" ? "at_limit" : sameStepOtherDigest ? "digest_changed" : "scope_mismatch";
    return deny(s.step, { reason });
  },
  "approval_pending.approval_denied.denied": ({ step }) => deny(step, { reason: "approval_denied" }),
  "approval_pending.approval_expired.denied": ({ step }) => deny(step, { reason: "approval_expired" }),
  "approval_pending.approval_voided.denied": ({ step }) => deny(step, { reason: "approval_voided" }),
  "allowed.dispatch_requested.rechecking": (s) => ({
    state: { tag: "rechecking", ...cleared(s) },
    effects: [{ kind: "run_final_check" }],
  }),
  "rechecking.final_check_allowed.authorized": (s) => ({
    state: { tag: "authorized", ...cleared(s) },
    effects: [{ kind: "hand_to_receipt" }],
  }),
  "rechecking.final_check_reassessment_required.evaluated": (s, { policyRevision }) => ({
    state: { tag: "evaluated", step: s.step, policyRevision },
    effects: s.invocation === undefined ? [] : [{ kind: "void_approval", approvalId: s.invocation.approvalId }],
  }),
  "rechecking.final_check_denied.denied": ({ step }) => deny(step, { reason: "final_check_denied" }),
  "rechecking.final_check_condition_unmet.denied": ({ step }) => deny(step, { reason: "condition_unmet" }),
  "authorized.dispatch_ended_without_effect.allowed": (s, { reserved }) => ({
    state: { tag: "allowed", ...cleared(s) },
    effects: reserved && s.invocation !== undefined ? [{ kind: "release_invocation", invocation: s.invocation }] : [],
  }),
  "authorized.effect_observed.consumed": (s) => ({
    state: { tag: "consumed", ...cleared(s) },
    effects: s.invocation === undefined ? [] : [{ kind: "consume_invocation", invocation: s.invocation }],
  }),
};

const fire = bind(authorizationStep, guards, build);

/** A new authorization for one proposed step, before identity is checked. */
export function receiveRequest(stepFacts: StepFacts): AuthorizationState {
  return { tag: "received", step: stepFacts };
}

/** The authorization machine. An event the state does not accept is refused, never ignored. */
export const authorize: Transition<
  AuthorizationState,
  AuthorizationEvent,
  AuthorizationEffect,
  AuthorizationRejection
> = (state, event) => {
  const next = fire(state, event);
  return next === null ? err({ rejected: "invalid_transition", state, event }) : ok(next);
};

type CheckField = { [K in keyof FinalCheck]-?: FinalCheck[K] extends boolean ? K : never }[keyof FinalCheck];

/** Every boolean check field of `FinalCheck`. */
const CHECK_FIELDS = [
  "generationValid",
  "targetPreconditionsMatch",
  "digestMatches",
  "audienceMatches",
  "conditionsSatisfied",
  "revocationClear",
  "approvalValid",
] as const satisfies readonly CheckField[];

/** A boolean field added to `FinalCheck` fails typecheck here until it is listed above. */
const everyCheckListed: [Exclude<CheckField, (typeof CHECK_FIELDS)[number]>] extends [never] ? true : never = true;
void everyCheckListed;

/**
 * The one event a final check sends the authorization (a reassessment carries the check's policy revision):
 * - a revocation or a stale fence is always `final_check_denied`, whatever the result says;
 * - `reassessment_required` otherwise returns the request to evaluation;
 * - `allowed` counts only when every check field holds; an `allowed` result with a false field is malformed
 *   and is `final_check_denied`;
 * - a `denied` result whose only false field is `conditionsSatisfied` is `final_check_condition_unmet` (the
 *   approval stands); any other denial is `final_check_denied`.
 */
export function finalCheckEvent(check: FinalCheck): FinalCheckEvent {
  if (!check.revocationClear || !check.generationValid) return { type: "final_check_denied" };
  if (check.result === "reassessment_required") {
    return { type: "final_check_reassessment_required", policyRevision: check.policyRevision };
  }
  const failed = CHECK_FIELDS.filter((f) => !check[f]);
  if (check.result === "allowed") return { type: failed.length === 0 ? "final_check_allowed" : "final_check_denied" };
  return {
    type:
      failed.length === 1 && failed[0] === "conditionsSatisfied" ? "final_check_condition_unmet" : "final_check_denied",
  };
}
