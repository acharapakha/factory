// compile keeps every hard-deny and protected entry from the floor, the catalogue default and the resolved
// values; matchProtected finds every protected path a change touches and treats what it cannot read as protected.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, type HardDenyFloor, matchProtected, type PolicyValues } from "../src/index.ts";

const CATALOGUE_DEFAULT = [".github/**", "**/CHARTER.md", "**/policy/**", "**/evals/**"];

const RESOLVED: PolicyValues = {
  "policy.preset": "supervised",
  "policy.hard_deny": ["poc-to-main", "agent-writes-policy"],
  "policy.protected_paths": ["**/policy/**", "biome.json"],
  "policy.approval.action_ttl": { t2: "30m", t3: "15m" },
  "policy.cache_max_age": "30s",
  "policy.approval.t2_quorum_allowed": false,
  "approvals.approver": "owner",
  "approvals.structured_facts_model": "off",
  "project.ship_gate.policy": "always_ask",
  "project.boundary": ["repo-1"],
  "project.trust.sources": ["acct-owner"],
  "taint.pinned_dependencies": "untrusted",
  "ci.tainted_mode": "after_approval",
  "project.ci.runners": [],
  "research.sensitive_web": "release",
  "research.release.max_bytes": 2000,
  "research.trusted_origins": [],
  "policy.research.mode": "code_first",
  "secrets.on_detect": "quarantine",
  "project.knowledge.shared_scopes": [],
};

const FLOOR: HardDenyFloor = { hardDeny: ["poc-to-main", "core-floor"], protectedPaths: ["tooling-boundaries/**"] };

test("compile never drops a hard-deny or protected entry, from the floor, the default or the resolved values", () => {
  const emptied: PolicyValues = { ...RESOLVED, "policy.hard_deny": [], "policy.protected_paths": [] };
  for (const values of [RESOLVED, emptied]) {
    const c = compile(values, FLOOR);
    for (const id of [...FLOOR.hardDeny, ...values["policy.hard_deny"]]) assert.ok(c.hardDeny.includes(id), id);
    for (const p of [...CATALOGUE_DEFAULT, ...FLOOR.protectedPaths, ...values["policy.protected_paths"]])
      assert.ok(c.protectedPaths.includes(p), p);
  }
});

test("compile lists each entry once, in code-unit order, whatever the input order", () => {
  const c = compile(RESOLVED, FLOOR);
  assert.deepEqual(c.hardDeny, ["agent-writes-policy", "core-floor", "poc-to-main"]);
  const reversed = compile(
    { ...RESOLVED, "policy.protected_paths": [...RESOLVED["policy.protected_paths"]].reverse() },
    { hardDeny: [...FLOOR.hardDeny].reverse(), protectedPaths: FLOOR.protectedPaths },
  );
  assert.deepEqual(reversed, c);
  assert.equal(new Set(c.protectedPaths).size, c.protectedPaths.length);
});

test("compile carries every other policy value through unchanged", () => {
  const { "policy.hard_deny": _, "policy.protected_paths": __, ...rest } = RESOLVED;
  assert.deepEqual(compile(RESOLVED, FLOOR).values, rest);
});

const DEFAULT_RULES = CATALOGUE_DEFAULT;

test("matchProtected finds a path under each default rule, at any depth, and not its look-alikes", () => {
  const hits: [string, string][] = [
    [".github/workflows/ci.yml", ".github/**"],
    ["CHARTER.md", "**/CHARTER.md"],
    ["packages/domain-policy/CHARTER.md", "**/CHARTER.md"],
    ["policy/rules.ts", "**/policy/**"],
    ["packages/x/src/policy/rules.ts", "**/policy/**"],
    ["evals/suite/a.json", "**/evals/**"],
  ];
  for (const [path, rule] of hits) assert.deepEqual(matchProtected([path], DEFAULT_RULES), [{ path, rule }], path);
  for (const path of ["README.md", "CHARTER.md.bak", "src/policyx/a.ts", "x.github/a", "docs/CHARTER.mdx"])
    assert.deepEqual(matchProtected([path], DEFAULT_RULES), [], path);
});

test("matchProtected reports every rule each path hits, for every path in the change", () => {
  const r = matchProtected(["a/policy/CHARTER.md", "README.md", ".github/x"], DEFAULT_RULES);
  assert.deepEqual(r, [
    { path: "a/policy/CHARTER.md", rule: "**/CHARTER.md" },
    { path: "a/policy/CHARTER.md", rule: "**/policy/**" },
    { path: ".github/x", rule: ".github/**" },
  ]);
});

test("* and ? stay within one segment", () => {
  assert.deepEqual(matchProtected(["a/b.json"], ["*.json"]), []);
  assert.equal(matchProtected(["b.json"], ["*.json"]).length, 1);
  assert.equal(matchProtected(["v1/x"], ["v?/x"]).length, 1);
  assert.deepEqual(matchProtected(["v1/2/x"], ["v?/x"]), []);
});

test("matching ignores case, so a case-only rename cannot slip past on a case-insensitive checkout", () => {
  assert.equal(matchProtected([".GitHub/workflows/ci.yml"], DEFAULT_RULES).length, 1);
  assert.equal(matchProtected(["pkg/charter.md"], DEFAULT_RULES).length, 1);
});

test("a path that is not a plain relative path is protected", () => {
  for (const path of ["", "/etc/x", "a/../.github/x", "./.github/x", "a//b", "a\\b", "a/", "a\u0000b"])
    assert.deepEqual(matchProtected([path], ["nothing-matches"]), [{ path, unnormalized: true }], JSON.stringify(path));
});

test("a rule with glob syntax the matcher does not support protects every path", () => {
  for (const rule of ["{a,b}/x", "[ab]/x", "!x"])
    assert.deepEqual(matchProtected(["README.md"], [rule]), [{ path: "README.md", rule }], rule);
});

test("a rule that is not a plain relative glob protects every path instead of none", () => {
  for (const rule of ["/.github/**", "./.github/**", ".github/", "", " .github/**", ".github\\**", "a/../b"])
    assert.deepEqual(matchProtected(["README.md"], [rule]), [{ path: "README.md", rule }], JSON.stringify(rule));
});
