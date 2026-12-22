// The remember_rule machine and its within_bounds check through the package entry. A rule replaces repeated
// lowest-tier action approvals only, within fixed bounds; every bound that does not hold refuses the grant.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Instant } from "@acharapakha/factory-contracts/kernel";
import {
  type ActionClassFacts,
  proposeRule,
  REMEMBER_MAX_USES,
  REMEMBER_PROJECT_MAX_MS,
  type RememberRule,
  type RememberRuleEvent,
  type RememberRuleState,
  type RuleGrantFacts,
  rememberRuleBounds,
  rememberRuleTransition,
} from "../src/index.ts";

const at = (ms: number): Instant => JSON.parse(String(ms));
const DAY = 86_400_000;
const NOW = at(1_000);

const RULE: RememberRule = {
  ruleId: "r-1",
  scope: "project",
  actionClass: "new_dependency",
  target: { system: "github", object: "acme/app", refGlob: "feat/*" },
  proposerCondition: { untrusted: false },
  expiresAt: at(1_000 + DAY),
  maxUses: 3,
  grantedBy: "owner",
  policyRevision: "rev-1",
};
const T2_ACTION: ActionClassFacts = {
  id: "new_dependency",
  tier: "T2",
  approvalKind: "action",
  release: false,
  shipping: false,
  floored: false,
};
const FACTS: RuleGrantFacts = { actionClass: T2_ACTION, now: NOW };

const rule = (over: Partial<RememberRule>): RememberRule => ({ ...RULE, ...over });
const facts = (over: Partial<ActionClassFacts>, rest: Partial<RuleGrantFacts> = {}): RuleGrantFacts => ({
  ...FACTS,
  actionClass: { ...T2_ACTION, ...over },
  ...rest,
});

function run(state: RememberRuleState, events: readonly RememberRuleEvent[]): RememberRuleState {
  let current = state;
  for (const event of events) {
    const next = rememberRuleTransition(current, event);
    assert.ok(next.ok, `${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

// Why: a rule may only stand in for a T2 action approval; a T3 action, a gate, a release, a shipping effect or a
// floored cell must always reach the owner, so each refuses the grant with its own reason.
test("within_bounds holds only for a T2 action approval outside every floor, release and shipping effect", () => {
  assert.deepEqual(rememberRuleBounds(RULE, FACTS), []);
  const cases: [string, RuleGrantFacts][] = [
    ["action_class_mismatch", facts({ id: "merge" })],
    ["not_t2", facts({ tier: "T3" })],
    ["not_t2", facts({ tier: "T1" })],
    ["not_action_approval", facts({ approvalKind: "gate" })],
    ["release", facts({ release: true })],
    ["shipping_effect", facts({ shipping: true })],
    ["floor", facts({ floored: true })],
  ];
  for (const [reason, f] of cases) assert.deepEqual(rememberRuleBounds(RULE, f), [reason], reason);
});

// Why: a rule whose proposer predicate can match an untrusted and sensitive context would let exactly the context
// the taint rules distrust act without the owner.
test("within_bounds refuses a proposer condition that can match an untrusted and sensitive context", () => {
  assert.deepEqual(rememberRuleBounds(rule({ proposerCondition: { sensitive: false } }), FACTS), []);
  assert.deepEqual(rememberRuleBounds(rule({ proposerCondition: { untrusted: false, sensitive: true } }), FACTS), []);
  for (const cond of [{}, { sensitive: true }, JSON.parse('{"untrusted":true,"sensitive":true}')])
    assert.deepEqual(rememberRuleBounds(rule({ proposerCondition: cond }), FACTS), ["proposer_untrusted_sensitive"]);
});

// Why: a rule names one exact system and object; a pattern there, or an alternation in the ref glob, would cover
// targets the owner never saw.
test("within_bounds refuses a target that is not exact, or a ref glob that is more than one pattern", () => {
  assert.deepEqual(rememberRuleBounds(rule({ target: { system: "github", object: "acme/app" } }), FACTS), []);
  for (const target of [
    { system: "github", object: "acme/*" },
    { system: "*", object: "acme/app" },
    { system: "github", object: "" },
  ])
    assert.deepEqual(rememberRuleBounds(rule({ target }), FACTS), ["target_not_exact"], JSON.stringify(target));
  for (const refGlob of ["", "{main,feat/*}"])
    assert.deepEqual(rememberRuleBounds(rule({ target: { ...RULE.target, refGlob } }), FACTS), ["ref_glob"], refGlob);
});

// Why: a rule never outlives its bound: the session for a session rule, seven days for a project rule; an expiry
// that is past, missing or not a whole instant would make it unbounded.
test("within_bounds refuses an expiry past its scope's bound, in the past, or not finite", () => {
  const sessionEnd = at(1_000 + 3_600_000);
  const session = rule({ scope: "session", expiresAt: sessionEnd });
  assert.deepEqual(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: sessionEnd }), []);
  assert.deepEqual(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: at(1_000 + 60_000) }), ["expiry_bound"]);
  assert.deepEqual(rememberRuleBounds(session, FACTS), ["expiry_bound"], "a session rule needs the session's end");
  assert.deepEqual(rememberRuleBounds(rule({ expiresAt: at(1_000 + REMEMBER_PROJECT_MAX_MS) }), FACTS), []);
  assert.deepEqual(rememberRuleBounds(rule({ expiresAt: at(1_001 + REMEMBER_PROJECT_MAX_MS) }), FACTS), [
    "expiry_bound",
  ]);
  assert.deepEqual(rememberRuleBounds(rule({ expiresAt: NOW }), FACTS), ["expiry_bound"]);
  assert.deepEqual(rememberRuleBounds(rule({ expiresAt: JSON.parse("1e400") }), FACTS), ["expiry_bound"]);
  assert.equal(REMEMBER_PROJECT_MAX_MS, 7 * DAY);
});

// Why: a rule's uses are finite and small; zero, a fraction or more than the cap would let it run unbounded.
test("within_bounds refuses maxUses outside 1..20", () => {
  assert.deepEqual(rememberRuleBounds(rule({ maxUses: REMEMBER_MAX_USES }), FACTS), []);
  for (const maxUses of [0, 21, 1.5])
    assert.deepEqual(rememberRuleBounds(rule({ maxUses }), FACTS), ["max_uses"], `${maxUses}`);
  assert.equal(REMEMBER_MAX_USES, 20);
});

// Why: the machine applies the same check: a grant out of bounds ends refused and names why; one within bounds
// activates with all its uses.
test("owner_grants activates a rule within bounds and refuses one outside them", () => {
  assert.deepEqual(run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]), {
    tag: "active",
    rule: RULE,
    grantedAt: NOW,
    usesLeft: 3,
  });
  assert.deepEqual(run(proposeRule(RULE), [{ type: "owner_grants", facts: facts({ tier: "T3" }) }]), {
    tag: "refused",
    rule: RULE,
    violations: ["not_t2"],
  });
});

// Why: every use is counted, and the last one closes the rule, so it can never authorize more than maxUses actions.
test("each use consumes one; the last use exhausts the rule", () => {
  const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
  const use: RememberRuleEvent = { type: "used", at: at(2_000) };
  assert.deepEqual(run(active, [use]), { tag: "active", rule: RULE, grantedAt: NOW, usesLeft: 2 });
  assert.equal(run(active, [use, use, use]).tag, "exhausted");
  const after = rememberRuleTransition(run(active, [use, use, use]), use);
  assert.ok(!after.ok);
});

// Why: a use at or after the expiry must not be counted as authorized, even before the expiry timer has fired.
test("a use at or after the expiry is rejected as rule_expired", () => {
  const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
  const late = rememberRuleTransition(active, { type: "used", at: RULE.expiresAt });
  assert.ok(!late.ok);
  assert.equal(late.error.rejected, "rule_expired");
});

// Why: a session's end closes only a session rule; a project rule lives to its own expiry. Revocation by the owner
// or by a policy tightening closes either.
test("session end expires only a session rule; revocation and tightening revoke any active rule", () => {
  const session = rule({ scope: "session" });
  const grant: RememberRuleEvent = { type: "owner_grants", facts: { ...FACTS, sessionEndsAt: RULE.expiresAt } };
  assert.equal(run(proposeRule(session), [grant, { type: "session_ended" }]).tag, "expired");
  const project = run(proposeRule(RULE), [grant]);
  const ended = rememberRuleTransition(project, { type: "session_ended" });
  assert.ok(!ended.ok);
  assert.equal(ended.error.rejected, "invalid_transition");
  assert.equal(run(project, [{ type: "ttl_elapsed" }]).tag, "expired");
  assert.deepEqual(run(project, [{ type: "owner_revokes" }]), { tag: "revoked", rule: RULE, by: "owner" });
  assert.deepEqual(run(project, [{ type: "policy_tightened" }]), { tag: "revoked", rule: RULE, by: "policy" });
});

// Why: a comparison with NaN, Infinity or a string is false or coerced, so an unreadable clock or session end would
// leave the rule unbounded.
test("within_bounds refuses a grant time or a session end it cannot order", () => {
  const session = rule({ scope: "session" });
  const end = RULE.expiresAt;
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, "1000", null]) {
    const t = bad as Instant;
    assert.deepEqual(rememberRuleBounds(RULE, { ...FACTS, now: t }), ["expiry_bound"], `project now ${bad}`);
    assert.deepEqual(rememberRuleBounds(session, { ...FACTS, now: t, sessionEndsAt: end }), ["expiry_bound"]);
    assert.deepEqual(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: t }), ["expiry_bound"], `end ${bad}`);
  }
  assert.deepEqual(rememberRuleBounds(rule({ expiresAt: JSON.parse('"2000"') }), FACTS), ["expiry_bound"]);
});

// Why: a pattern test on a missing or non-string target matches nothing, which would read as an exact target.
test("within_bounds refuses a target or an action class that is not a string", () => {
  for (const target of ['{"object":"acme/app"}', '{"system":"github"}', '{"system":"github","object":["acme/app"]}'])
    assert.deepEqual(rememberRuleBounds(rule({ target: JSON.parse(target) }), FACTS), ["target_not_exact"], target);
  const refGlob = JSON.parse('{"system":"github","object":"acme/app","refGlob":null}');
  assert.deepEqual(rememberRuleBounds(rule({ target: refGlob }), FACTS), ["ref_glob"]);
  const none = JSON.parse("null");
  assert.deepEqual(rememberRuleBounds(rule({ actionClass: none }), facts({ id: none })), ["action_class_mismatch"]);
});

// Why: a use authorizes an action, so its time must lie between the grant and the expiry, and the stored count must
// be one the machine can spend.
test("a use at an unreadable time, before the grant, or on an unreadable count is rejected as invalid_input", () => {
  const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
  for (const t of [Number.NaN, Number.NEGATIVE_INFINITY, 1.5, "2000", null, 999]) {
    const next = rememberRuleTransition(active, { type: "used", at: t as Instant });
    assert.ok(!next.ok, `${t}`);
    assert.equal(next.error.rejected, "invalid_input", `${t}`);
  }
  const once = rule({ maxUses: 1 });
  const broken: [string, RememberRule, Instant, number][] = [
    ["NaN left", RULE, NOW, Number.NaN],
    ["Infinity left", RULE, NOW, Number.POSITIVE_INFINITY],
    ["none left", RULE, NOW, 0],
    ["a fraction left", RULE, NOW, 1.5],
    ["more left than the rule carries", once, NOW, 2],
    ["more than the cap", rule({ maxUses: REMEMBER_MAX_USES + 1 }), NOW, 1],
    ["a life longer than the bound", rule({ expiresAt: at(1_001 + REMEMBER_PROJECT_MAX_MS) }), NOW, 1],
    ["an unreadable grant time", RULE, Number.NaN as Instant, 1],
    ["no rule id", rule({ ruleId: "" }), NOW, 1],
    ["an unknown scope", rule({ scope: JSON.parse('"forever"') }), NOW, 1],
  ];
  for (const [what, stored, grantedAt, usesLeft] of broken) {
    const next = rememberRuleTransition(
      { tag: "active", rule: stored, grantedAt, usesLeft },
      { type: "used", at: NOW },
    );
    assert.ok(!next.ok, what);
    assert.equal(next.error.rejected, "invalid_input", what);
  }
  const session = rule({ scope: "session" });
  const used = rememberRuleTransition(
    { tag: "active", rule: session, grantedAt: NOW, usesLeft: 1 },
    { type: "used", at: NOW },
  );
  assert.ok(used.ok, "a stored session rule needs no session end to be used");
});

// Why: every decision a rule makes cites the rule, who granted it and the policy it was granted under; a rule without
// them would act with nothing to trace or revoke it by.
test("within_bounds refuses a rule without its id, its granter or its policy revision", () => {
  for (const field of ["ruleId", "grantedBy", "policyRevision"])
    for (const bad of ["", null, undefined, 1])
      assert.deepEqual(rememberRuleBounds({ ...RULE, [field]: bad }, FACTS), ["identity_missing"], `${field} ${bad}`);
});
