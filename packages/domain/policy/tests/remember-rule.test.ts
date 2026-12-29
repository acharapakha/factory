// The remember_rule machine and its within_bounds check through the package entry. A rule replaces repeated
// lowest-tier action approvals only, within fixed bounds; every bound that does not hold refuses the grant.
import { describe, expect, it } from "bun:test";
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
    if (!next.ok) expect.unreachable(`${current.tag} refused ${event.type}`);
    current = next.value.state;
  }
  return current;
}

describe("remember rule", () => {
  // Why: a rule may only stand in for a T2 action approval; a T3 action, a gate, a release, a shipping effect or a
  // floored cell must always reach the owner, so each refuses the grant with its own reason.
  it("within_bounds holds only for a T2 action approval outside every floor, release and shipping effect", () => {
    expect(rememberRuleBounds(RULE, FACTS)).toStrictEqual([]);
    const cases: [string, RuleGrantFacts][] = [
      ["action_class_mismatch", facts({ id: "merge" })],
      ["not_t2", facts({ tier: "T3" })],
      ["not_t2", facts({ tier: "T1" })],
      ["not_action_approval", facts({ approvalKind: "gate" })],
      ["release", facts({ release: true })],
      ["shipping_effect", facts({ shipping: true })],
      ["floor", facts({ floored: true })],
    ];
    for (const [reason, f] of cases) expect<unknown>(rememberRuleBounds(RULE, f), reason).toStrictEqual([reason]);
  });

  // Why: a rule whose proposer predicate can match an untrusted and sensitive context would let exactly the context
  // the taint rules distrust act without the owner.
  it("within_bounds refuses a proposer condition that can match an untrusted and sensitive context", () => {
    expect(rememberRuleBounds(rule({ proposerCondition: { sensitive: false } }), FACTS)).toStrictEqual([]);
    expect(rememberRuleBounds(rule({ proposerCondition: { untrusted: false, sensitive: true } }), FACTS)).toStrictEqual(
      [],
    );
    for (const cond of [{}, { sensitive: true }, JSON.parse('{"untrusted":true,"sensitive":true}')])
      expect(rememberRuleBounds(rule({ proposerCondition: cond }), FACTS)).toStrictEqual([
        "proposer_untrusted_sensitive",
      ]);
  });

  // Why: a rule names one exact system and object; a pattern there, or an alternation in the ref glob, would cover
  // targets the owner never saw.
  it("within_bounds refuses a target that is not exact, or a ref glob that is more than one pattern", () => {
    expect(rememberRuleBounds(rule({ target: { system: "github", object: "acme/app" } }), FACTS)).toStrictEqual([]);
    for (const target of [
      { system: "github", object: "acme/*" },
      { system: "*", object: "acme/app" },
      { system: "github", object: "" },
    ])
      expect(rememberRuleBounds(rule({ target }), FACTS), JSON.stringify(target)).toStrictEqual(["target_not_exact"]);
    for (const refGlob of ["", "{main,feat/*}"])
      expect(rememberRuleBounds(rule({ target: { ...RULE.target, refGlob } }), FACTS), refGlob).toStrictEqual([
        "ref_glob",
      ]);
  });

  // Why: a rule never outlives its bound: the session for a session rule, seven days for a project rule; an expiry
  // that is past, missing or not a whole instant would make it unbounded.
  it("within_bounds refuses an expiry past its scope's bound, in the past, or not finite", () => {
    const sessionEnd = at(1_000 + 3_600_000);
    const session = rule({ scope: "session", expiresAt: sessionEnd });
    expect(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: sessionEnd })).toStrictEqual([]);
    expect(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: at(1_000 + 60_000) })).toStrictEqual([
      "expiry_bound",
    ]);
    expect(rememberRuleBounds(session, FACTS), "a session rule needs the session's end").toStrictEqual([
      "expiry_bound",
    ]);
    expect(rememberRuleBounds(rule({ expiresAt: at(1_000 + REMEMBER_PROJECT_MAX_MS) }), FACTS)).toStrictEqual([]);
    expect(rememberRuleBounds(rule({ expiresAt: at(1_001 + REMEMBER_PROJECT_MAX_MS) }), FACTS)).toStrictEqual([
      "expiry_bound",
    ]);
    expect(rememberRuleBounds(rule({ expiresAt: NOW }), FACTS)).toStrictEqual(["expiry_bound"]);
    expect(rememberRuleBounds(rule({ expiresAt: JSON.parse("1e400") }), FACTS)).toStrictEqual(["expiry_bound"]);
    expect(REMEMBER_PROJECT_MAX_MS).toBe(7 * DAY);
  });

  // Why: a rule's uses are finite and small; zero, a fraction or more than the cap would let it run unbounded.
  it("within_bounds refuses maxUses outside 1..20", () => {
    expect(rememberRuleBounds(rule({ maxUses: REMEMBER_MAX_USES }), FACTS)).toStrictEqual([]);
    for (const maxUses of [0, 21, 1.5])
      expect(rememberRuleBounds(rule({ maxUses }), FACTS), `${maxUses}`).toStrictEqual(["max_uses"]);
    if (REMEMBER_MAX_USES !== 20) expect.unreachable();
  });

  // Why: the machine applies the same check: a grant out of bounds ends refused and names why; one within bounds
  // activates with all its uses.
  it("owner_grants activates a rule within bounds and refuses one outside them", () => {
    expect(run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }])).toStrictEqual({
      tag: "active",
      rule: RULE,
      grantedAt: NOW,
      usesLeft: 3,
    });
    expect(run(proposeRule(RULE), [{ type: "owner_grants", facts: facts({ tier: "T3" }) }])).toStrictEqual({
      tag: "refused",
      rule: RULE,
      violations: ["not_t2"],
    });
  });

  // Why: every use is counted, and the last one closes the rule, so it can never authorize more than maxUses actions.
  it("each use consumes one; the last use exhausts the rule", () => {
    const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
    const use: RememberRuleEvent = { type: "used", at: at(2_000) };
    expect(run(active, [use])).toStrictEqual({ tag: "active", rule: RULE, grantedAt: NOW, usesLeft: 2 });
    if (run(active, [use, use, use]).tag !== "exhausted") expect.unreachable();
    const after = rememberRuleTransition(run(active, [use, use, use]), use);
    if (after.ok) expect.unreachable();
  });

  // Why: a use at or after the expiry must not be counted as authorized, even before the expiry timer has fired.
  it("a use at or after the expiry is rejected as rule_expired", () => {
    const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
    const late = rememberRuleTransition(active, { type: "used", at: RULE.expiresAt });
    if (late.ok) expect.unreachable();
    if (late.error.rejected !== "rule_expired") expect.unreachable();
  });

  // Why: a session's end closes only a session rule; a project rule lives to its own expiry. Revocation by the owner
  // or by a policy tightening closes either.
  it("session end expires only a session rule; revocation and tightening revoke any active rule", () => {
    const session = rule({ scope: "session" });
    const grant: RememberRuleEvent = { type: "owner_grants", facts: { ...FACTS, sessionEndsAt: RULE.expiresAt } };
    if (run(proposeRule(session), [grant, { type: "session_ended" }]).tag !== "expired") expect.unreachable();
    const project = run(proposeRule(RULE), [grant]);
    const ended = rememberRuleTransition(project, { type: "session_ended" });
    if (ended.ok) expect.unreachable();
    if (ended.error.rejected !== "invalid_transition") expect.unreachable();
    if (run(project, [{ type: "ttl_elapsed" }]).tag !== "expired") expect.unreachable();
    expect(run(project, [{ type: "owner_revokes" }])).toStrictEqual({ tag: "revoked", rule: RULE, by: "owner" });
    expect(run(project, [{ type: "policy_tightened" }])).toStrictEqual({ tag: "revoked", rule: RULE, by: "policy" });
  });

  // Why: a comparison with NaN, Infinity or a string is false or coerced, so an unreadable clock or session end would
  // leave the rule unbounded.
  it("within_bounds refuses a grant time or a session end it cannot order", () => {
    const session = rule({ scope: "session" });
    const end = RULE.expiresAt;
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1.5, "1000", null]) {
      const t = bad as Instant;
      expect(rememberRuleBounds(RULE, { ...FACTS, now: t }), `project now ${bad}`).toStrictEqual(["expiry_bound"]);
      expect(rememberRuleBounds(session, { ...FACTS, now: t, sessionEndsAt: end })).toStrictEqual(["expiry_bound"]);
      expect(rememberRuleBounds(session, { ...FACTS, sessionEndsAt: t }), `end ${bad}`).toStrictEqual(["expiry_bound"]);
    }
    expect(rememberRuleBounds(rule({ expiresAt: JSON.parse('"2000"') }), FACTS)).toStrictEqual(["expiry_bound"]);
  });

  // Why: a pattern test on a missing or non-string target matches nothing, which would read as an exact target.
  it("within_bounds refuses a target or an action class that is not a string", () => {
    for (const target of ['{"object":"acme/app"}', '{"system":"github"}', '{"system":"github","object":["acme/app"]}'])
      expect(rememberRuleBounds(rule({ target: JSON.parse(target) }), FACTS), target).toStrictEqual([
        "target_not_exact",
      ]);
    const refGlob = JSON.parse('{"system":"github","object":"acme/app","refGlob":null}');
    expect(rememberRuleBounds(rule({ target: refGlob }), FACTS)).toStrictEqual(["ref_glob"]);
    const none = JSON.parse("null");
    expect(rememberRuleBounds(rule({ actionClass: none }), facts({ id: none }))).toStrictEqual([
      "action_class_mismatch",
    ]);
  });

  // Why: a use authorizes an action, so its time must lie between the grant and the expiry, and the stored count must
  // be one the machine can spend.
  it("a use at an unreadable time, before the grant, or on an unreadable count is rejected as invalid_input", () => {
    const active = run(proposeRule(RULE), [{ type: "owner_grants", facts: FACTS }]);
    for (const t of [Number.NaN, Number.NEGATIVE_INFINITY, 1.5, "2000", null, 999]) {
      const next = rememberRuleTransition(active, { type: "used", at: t as Instant });
      if (next.ok) expect.unreachable(`${t}`);
      expect(next.error.rejected, `${t}`).toBe("invalid_input");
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
      if (next.ok) expect.unreachable(what);
      expect(next.error.rejected, what).toBe("invalid_input");
    }
    const session = rule({ scope: "session" });
    const used = rememberRuleTransition(
      { tag: "active", rule: session, grantedAt: NOW, usesLeft: 1 },
      { type: "used", at: NOW },
    );
    if (!used.ok) expect.unreachable("a stored session rule needs no session end to be used");
  });

  // Why: every decision a rule makes cites the rule, who granted it and the policy it was granted under; a rule without
  // them would act with nothing to trace or revoke it by.
  it("within_bounds refuses a rule without its id, its granter or its policy revision", () => {
    for (const field of ["ruleId", "grantedBy", "policyRevision"])
      for (const bad of ["", null, undefined, 1])
        expect(rememberRuleBounds({ ...RULE, [field]: bad }, FACTS), `${field} ${bad}`).toStrictEqual([
          "identity_missing",
        ]);
  });
});
