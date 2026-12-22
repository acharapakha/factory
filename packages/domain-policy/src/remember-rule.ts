// The "remember this" rule as typed code, with its within_bounds check. The table is generated from
// machines/remember_rule.machine.json; this file holds each state's data, the guards and what each transition
// builds. A rule only ever stands in for a T2 action approval; every bound that does not hold refuses the grant.

import { err, type Instant, ok, type Transition } from "@acharapakha/factory-kernel";
import { isInstant, isRecord, isText, isWithin } from "./input.ts";
import {
  type EventOf,
  type FromOf,
  type RememberRuleGuard,
  type RememberRuleTransitionId,
  rememberRuleStep,
  type ToOf,
} from "./machines/remember_rule.generated.ts";

/** The most uses a rule may carry. */
export const REMEMBER_MAX_USES = 20;
/** The longest a project-scoped rule may live from its grant. */
export const REMEMBER_PROJECT_MAX_MS = 7 * 86_400_000;

export interface RememberRule {
  readonly ruleId: string;
  /** `session` lives at the session layer and ends with it; `project` at the project layer. */
  readonly scope: "session" | "project";
  readonly actionClass: string;
  /** One exact system and object, with at most one ref pattern. */
  readonly target: { readonly system: string; readonly object: string; readonly refGlob?: string };
  /** The proposing contexts the rule applies to; it must never match one that is untrusted and sensitive. */
  readonly proposerCondition: { readonly untrusted?: false; readonly sensitive?: boolean };
  readonly expiresAt: Instant;
  readonly maxUses: number;
  readonly grantedBy: string;
  readonly policyRevision: string;
}

/** What compiled policy says about the rule's action class; the caller resolves it. */
export interface ActionClassFacts {
  /** The action class these facts describe; it must be the rule's. */
  readonly id: string;
  readonly tier: "T0" | "T1" | "T2" | "T3";
  readonly approvalKind: "action" | "gate";
  readonly release: boolean;
  readonly shipping: boolean;
  /** A reach matrix cell for this class asks for a floor. */
  readonly floored: boolean;
}

export interface RuleGrantFacts {
  readonly actionClass: ActionClassFacts;
  readonly now: Instant;
  /** When the session ends; a session-scoped rule without it is unbounded and refused. */
  readonly sessionEndsAt?: Instant;
}

export type RuleBoundViolation =
  | "identity_missing"
  | "action_class_mismatch"
  | "not_t2"
  | "not_action_approval"
  | "release"
  | "shipping_effect"
  | "floor"
  | "proposer_untrusted_sensitive"
  | "target_not_exact"
  | "ref_glob"
  | "expiry_bound"
  | "max_uses";

const GLOB = /[*?[\]{}]/;
const isExact = (v: unknown): boolean => isText(v) && !GLOB.test(v);

/** The expiry is after the grant, and a project rule's within its limit; the session's end is checked at the grant. */
function lifetimeWithin(rule: RememberRule, grantedAt: Instant): boolean {
  if (!isInstant(rule.expiresAt) || !isInstant(grantedAt) || rule.expiresAt <= grantedAt) return false;
  return (
    rule.scope === "session" || (rule.scope === "project" && rule.expiresAt - grantedAt <= REMEMBER_PROJECT_MAX_MS)
  );
}

function expiryWithin(rule: RememberRule, { now, sessionEndsAt }: RuleGrantFacts): boolean {
  if (!lifetimeWithin(rule, now)) return false;
  return rule.scope === "project" || (isInstant(sessionEndsAt) && rule.expiresAt <= sessionEndsAt);
}

const identified = (rule: RememberRule): boolean => [rule.ruleId, rule.grantedBy, rule.policyRevision].every(isText);

/** Every bound the rule breaks at its grant, in a fixed order; empty when the rule is within bounds. */
export function rememberRuleBounds(rule: RememberRule, facts: RuleGrantFacts): readonly RuleBoundViolation[] {
  const c = facts.actionClass;
  const { system, object, refGlob } = rule.target;
  const out: RuleBoundViolation[] = [];
  if (!identified(rule)) out.push("identity_missing");
  if (!isText(c.id) || c.id !== rule.actionClass) out.push("action_class_mismatch");
  if (c.tier !== "T2") out.push("not_t2");
  if (c.approvalKind !== "action") out.push("not_action_approval");
  if (c.release !== false) out.push("release");
  if (c.shipping !== false) out.push("shipping_effect");
  if (c.floored !== false) out.push("floor");
  if (rule.proposerCondition.untrusted !== false && rule.proposerCondition.sensitive !== false)
    out.push("proposer_untrusted_sensitive");
  if (!isExact(system) || !isExact(object)) out.push("target_not_exact");
  if (refGlob !== undefined && (!isText(refGlob) || /[{}]/.test(refGlob))) out.push("ref_glob");
  if (!expiryWithin(rule, facts)) out.push("expiry_bound");
  if (!isWithin(rule.maxUses, 1, REMEMBER_MAX_USES)) out.push("max_uses");
  return out;
}

export type RememberRuleState =
  | { readonly tag: "proposed"; readonly rule: RememberRule }
  | {
      readonly tag: "active";
      readonly rule: RememberRule;
      readonly grantedAt: Instant;
      readonly usesLeft: number;
    }
  | { readonly tag: "refused"; readonly rule: RememberRule; readonly violations: readonly RuleBoundViolation[] }
  | { readonly tag: "exhausted"; readonly rule: RememberRule }
  | { readonly tag: "expired"; readonly rule: RememberRule }
  | { readonly tag: "revoked"; readonly rule: RememberRule; readonly by: "owner" | "policy" };

export type RememberRuleEvent =
  | { readonly type: "owner_grants"; readonly facts: RuleGrantFacts }
  /** One use, recorded with the decision fact that cites the rule. */
  | { readonly type: "used"; readonly at: Instant }
  | { readonly type: "ttl_elapsed" }
  | { readonly type: "session_ended" }
  | { readonly type: "owner_revokes" }
  /** A policy tightening that would deny the rule's scope. */
  | { readonly type: "policy_tightened" };

/**
 * `rule_expired`: a use at or after the expiry, before the timer fired. `invalid_input`: a use whose time is
 * unreadable or before the grant, or a stored rule whose times or uses left cannot be read. Nothing changes.
 */
export type RememberRuleRejection = "rule_expired" | "invalid_input" | "invalid_transition";

type Id = RememberRuleTransitionId;
type StateAt<T> = Extract<RememberRuleState, { readonly tag: T }>;
type EventFor<T> = Extract<RememberRuleEvent, { readonly type: T }>;
type Built<K extends Id> = { readonly state: StateAt<ToOf<K>>; readonly effects: readonly never[] };
type Builders = { readonly [K in Id]: (state: StateAt<FromOf<K>>, event: EventFor<EventOf<K>>) => Built<K> };

const build: Builders = {
  "proposed.owner_grants.active": ({ rule }, { facts }) => ({
    state: { tag: "active", rule, grantedAt: facts.now, usesLeft: rule.maxUses },
    effects: [],
  }),
  "proposed.owner_grants.refused": ({ rule }, { facts }) => ({
    state: { tag: "refused", rule, violations: rememberRuleBounds(rule, facts) },
    effects: [],
  }),
  "active.used.active": ({ rule, grantedAt, usesLeft }) => ({
    state: { tag: "active", rule, grantedAt, usesLeft: usesLeft - 1 },
    effects: [],
  }),
  "active.used.exhausted": ({ rule }) => ({ state: { tag: "exhausted", rule }, effects: [] }),
  "active.ttl_elapsed.expired": ({ rule }) => ({ state: { tag: "expired", rule }, effects: [] }),
  "active.session_ended.expired": ({ rule }) => ({ state: { tag: "expired", rule }, effects: [] }),
  "active.owner_revokes.revoked": ({ rule }) => ({ state: { tag: "revoked", rule, by: "owner" }, effects: [] }),
  "active.policy_tightened.revoked": ({ rule }) => ({ state: { tag: "revoked", rule, by: "policy" }, effects: [] }),
};

const leaves = <K extends Id>(id: K, state: RememberRuleState): state is StateAt<FromOf<K>> =>
  id.startsWith(`${state.tag}.`);
const firesOn = <K extends Id>(id: K, event: RememberRuleEvent): event is EventFor<EventOf<K>> =>
  id.split(".")[1] === event.type;

function fire<K extends Id>(id: K, state: RememberRuleState, event: RememberRuleEvent): Built<K> {
  if (!leaves(id, state) || !firesOn(id, event)) throw new Error(`transition ${id} does not fit ${state.tag}`);
  return build[id](state, event);
}

/** A rule the owner has not decided on yet. */
export function proposeRule(rule: RememberRule): RememberRuleState {
  return { tag: "proposed", rule };
}

function guards(state: RememberRuleState, event: RememberRuleEvent): (g: RememberRuleGuard) => boolean {
  return (g) => {
    switch (g) {
      case "within_bounds":
        return event.type === "owner_grants" && rememberRuleBounds(state.rule, event.facts).length === 0;
      case "uses_remain":
        return state.tag === "active" && state.usesLeft > 1;
      case "session_scope":
        return state.rule.scope === "session";
    }
  };
}

/** The one check of a stored active rule: it is identified, and its life and uses are within the bounds of its grant. */
function isStored({ rule, grantedAt, usesLeft }: StateAt<"active">): boolean {
  return (
    isRecord(rule) &&
    identified(rule) &&
    lifetimeWithin(rule, grantedAt) &&
    isWithin(rule.maxUses, 1, REMEMBER_MAX_USES) &&
    isWithin(usesLeft, 1, rule.maxUses)
  );
}

/** The remember rule machine. */
export const rememberRuleTransition: Transition<RememberRuleState, RememberRuleEvent, never, RememberRuleRejection> = (
  state,
  event,
) => {
  if (event.type === "used" && state.tag === "active") {
    if (!isStored(state) || !isInstant(event.at) || event.at < state.grantedAt)
      return err({ rejected: "invalid_input", state, event });
    if (event.at >= state.rule.expiresAt) return err({ rejected: "rule_expired", state, event });
  }
  const hit = rememberRuleStep(state.tag, event.type, guards(state, event));
  if (hit === null) return err({ rejected: "invalid_transition", state, event });
  return ok(fire(hit.id, state, event));
};
