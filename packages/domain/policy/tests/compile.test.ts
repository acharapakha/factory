// compile keeps every hard-deny and protected entry from the floor, the catalogue default and the resolved
// values; matchProtected finds every protected path a change touches and treats what it cannot read as protected.
import { describe, expect, it } from "bun:test";
import { compile, type HardDenyFloor, matchProtected, type PolicyValues } from "../src/index.ts";

const CATALOGUE_DEFAULT = [".github/**", "**/CHARTER.md", "**/policy/**", "**/evals/**"];

const RESOLVED: PolicyValues = {
  "session.tools": ["pipeline_read"],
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

const DEFAULT_RULES = CATALOGUE_DEFAULT;

/** Every ordering of a list: small inputs, so all of them rather than a sample. */
function permutations<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [[...xs]];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}

describe("compile", () => {
  it("compile never drops a hard-deny or protected entry, from the floor, the default or the resolved values", () => {
    const emptied: PolicyValues = { ...RESOLVED, "policy.hard_deny": [], "policy.protected_paths": [] };
    for (const values of [RESOLVED, emptied]) {
      const c = compile(values, FLOOR);
      for (const id of [...FLOOR.hardDeny, ...values["policy.hard_deny"]])
        expect(c.hardDeny.includes(id), id).toBeTruthy();
      for (const p of [...CATALOGUE_DEFAULT, ...FLOOR.protectedPaths, ...values["policy.protected_paths"]])
        expect(c.protectedPaths.includes(p), p).toBeTruthy();
    }
  });

  it("compile lists each entry once, in code-unit order, whatever the input order", () => {
    const c = compile(RESOLVED, FLOOR);
    expect(c.hardDeny).toStrictEqual(["agent-writes-policy", "core-floor", "poc-to-main"]);
    const reversed = compile(
      { ...RESOLVED, "policy.protected_paths": [...RESOLVED["policy.protected_paths"]].reverse() },
      { hardDeny: [...FLOOR.hardDeny].reverse(), protectedPaths: FLOOR.protectedPaths },
    );
    expect(reversed).toStrictEqual(c);
    expect(new Set(c.protectedPaths).size).toBe(c.protectedPaths.length);
  });

  it("compile carries every other policy value through unchanged", () => {
    const { "policy.hard_deny": _, "policy.protected_paths": __, ...rest } = RESOLVED;
    expect(compile(RESOLVED, FLOOR).values).toStrictEqual(rest);
  });

  it("matchProtected finds a path under each default rule, at any depth, and not its look-alikes", () => {
    const hits: [string, string][] = [
      [".github/workflows/ci.yml", ".github/**"],
      ["CHARTER.md", "**/CHARTER.md"],
      ["packages/domain/work/CHARTER.md", "**/CHARTER.md"],
      ["policy/rules.ts", "**/policy/**"],
      ["packages/x/src/policy/rules.ts", "**/policy/**"],
      ["evals/suite/a.json", "**/evals/**"],
    ];
    for (const [path, rule] of hits)
      expect(matchProtected([path], DEFAULT_RULES), path).toStrictEqual([{ path, rule }]);
    for (const path of ["README.md", "CHARTER.md.bak", "src/policyx/a.ts", "x.github/a", "docs/CHARTER.mdx"])
      expect(matchProtected([path], DEFAULT_RULES), path).toStrictEqual([]);
  });

  it("matchProtected reports every rule each path hits, for every path in the change", () => {
    const r = matchProtected(["a/policy/CHARTER.md", "README.md", ".github/x"], DEFAULT_RULES);
    expect(r).toStrictEqual([
      { path: "a/policy/CHARTER.md", rule: "**/CHARTER.md" },
      { path: "a/policy/CHARTER.md", rule: "**/policy/**" },
      { path: ".github/x", rule: ".github/**" },
    ]);
  });

  it("* and ? stay within one segment", () => {
    expect(matchProtected(["a/b.json"], ["*.json"])).toStrictEqual([]);
    expect(matchProtected(["b.json"], ["*.json"]).length).toBe(1);
    expect(matchProtected(["v1/x"], ["v?/x"]).length).toBe(1);
    expect(matchProtected(["v1/2/x"], ["v?/x"])).toStrictEqual([]);
  });

  it("matching ignores case, so a case-only rename cannot slip past on a case-insensitive checkout", () => {
    expect(matchProtected([".GitHub/workflows/ci.yml"], DEFAULT_RULES).length).toBe(1);
    expect(matchProtected(["pkg/charter.md"], DEFAULT_RULES).length).toBe(1);
  });

  it("a path that is not a plain relative path is protected", () => {
    for (const path of ["", "/etc/x", "a/../.github/x", "./.github/x", "a//b", "a\\b", "a/", "a\u0000b"])
      expect(matchProtected([path], ["nothing-matches"]), JSON.stringify(path)).toStrictEqual([
        { path, unnormalized: true },
      ]);
  });

  it("a rule with glob syntax the matcher does not support protects every path", () => {
    for (const rule of ["{a,b}/x", "[ab]/x", "!x", "policy/@(a|b)", "policy/+(a|b)", "policy/*(a|b)", "policy/?(a|b)"])
      expect(matchProtected(["README.md"], [rule]), rule).toStrictEqual([{ path: "README.md", rule }]);
  });

  it("a rule that is not a plain relative glob protects every path instead of none", () => {
    for (const rule of ["/.github/**", "./.github/**", ".github/", "", " .github/**", ".github\\**", "a/../b"])
      expect(matchProtected(["README.md"], [rule]), JSON.stringify(rule)).toStrictEqual([{ path: "README.md", rule }]);
  });

  it("protection holds across equivalent spellings: Unicode normalization, compatibility forms and case folding", () => {
    const nfc = "caf\u00e9";
    const nfd = "cafe\u0301";
    for (const [rule, path] of [
      [`**/${nfc}/**`, `docs/${nfd}/x.md`],
      [`**/${nfd}/**`, `docs/${nfc}/x.md`],
      ["**/CHARTER.md", "pkg/\uff23HARTER.md"], // fullwidth C
      ["**/evals/**", "a/eval\u017f/x"], // long s folds to s
      ["**/policy/**", "POLICY/x"],
      ["**/CHARTER.md", "pkg/CHARTER.\u216Fd"], // Roman numeral M folds to m
      ["stra\u00dfe/**", "STRA\u1e9eE/x"], // sharp s and capital sharp S fold alike
      ["STRA\u1e9eE/**", "stra\u00dfe/x"],
      ["\u039f\u0394\u03a5\u03a3\u03a3\u0395\u03a5\u03a3*", "\u03bf\u03b4\u03c5\u03c3\u03c3\u03b5\u03c5\u03c3x"], // final sigma before wildcard
    ] as const) {
      expect(matchProtected([path], [rule]), JSON.stringify([rule, path])).toStrictEqual([{ path, rule }]);
    }
    expect(matchProtected(["x/k.json"], ["x/\u212a.json"]).length, "Kelvin sign folds to k").toBe(1);
  });

  it("a path or rule whose normalization changes segment boundaries fails closed", () => {
    for (const path of ["a\uff0fb.json", "v\u2100/x", "a\uff0f..\uff0f.github/x", "\uff0e\uff0e/x"])
      expect(matchProtected([path], ["*.json"]), JSON.stringify(path)).toStrictEqual([{ path, unnormalized: true }]);
    for (const rule of ["a\uff0f*.json", "v\u2100/x"])
      expect(matchProtected(["README.md"], [rule]), JSON.stringify(rule)).toStrictEqual([{ path: "README.md", rule }]);
  });

  it("? matches one Unicode code point and keeps coverage across folding expansions", () => {
    for (const [rule, path] of [
      ["v?/x", "v\ud83d\ude00/x"], // astral code point (surrogate pair)
      ["v?/x", "v\u00df/x"], // ß expands to ss
      ["v?/x", "v\u1e9e/x"], // ẞ expands to ss
      ["v?/x", "v\ufb01/x"], // ﬁ expands to fi
      ["v?/x", "v\u0130/x"], // İ expands to i + combining dot
      ["stra\u00df?/x", "STRA\u1e9e\u00df/x"],
      ["caf\u00e9?/x", "cafe\u0301\u00df/x"],
    ] as const) {
      expect(matchProtected([path], [rule]), JSON.stringify([rule, path])).toStrictEqual([{ path, rule }]);
    }
    expect(matchProtected(["vss/x", "vfi/x"], ["v?/x"])).toStrictEqual([]);
  });

  it("duplicate rules from different sources in different spellings are all kept and all protect", () => {
    const values: PolicyValues = { ...RESOLVED, "policy.protected_paths": ["**/caf\u00e9/**", "**/CHARTER.md"] };
    const floor: HardDenyFloor = { hardDeny: [], protectedPaths: ["**/cafe\u0301/**", "**/charter.md"] };
    const c = compile(values, floor);
    for (const rule of ["**/caf\u00e9/**", "**/cafe\u0301/**", "**/CHARTER.md", "**/charter.md"])
      expect(c.protectedPaths.includes(rule), JSON.stringify(rule)).toBeTruthy();
    for (const path of ["x/caf\u00e9/y", "x/cafe\u0301/y", "p/Charter.md"])
      expect(matchProtected([path], c.protectedPaths).length >= 2, JSON.stringify(path)).toBeTruthy();
  });

  it("compile gives the same protection for every ordering and every split of entries between floor and values", () => {
    const deny = ["d-1", "d-2", "d-3"];
    const paths = ["**/a/**", "b.json", ".github/**", "**/CHARTER.md"];
    const expected = compile(
      { ...RESOLVED, "policy.hard_deny": deny, "policy.protected_paths": paths },
      {
        hardDeny: [],
        protectedPaths: [],
      },
    );
    for (const d of permutations(deny))
      for (const p of permutations(paths))
        for (let split = 0; split <= p.length; split++) {
          const c = compile(
            { ...RESOLVED, "policy.hard_deny": d.slice(split % 2), "policy.protected_paths": p.slice(split) },
            { hardDeny: d.slice(0, (split % 2) + 1), protectedPaths: p.slice(0, split) },
          );
          expect(c.hardDeny, JSON.stringify([d, split])).toStrictEqual(expected.hardDeny);
          expect(c.protectedPaths, JSON.stringify([p, split])).toStrictEqual(expected.protectedPaths);
        }
  });

  it("a control character in a path does not hide it from a ** rule", () => {
    for (const path of [
      "a\nb/CHARTER.md",
      ".github/ci\n.yml",
      "x/a\rb/policy/y",
      ".github/a\u2028b",
      ".github/a\u2029b",
    ])
      expect(matchProtected([path], DEFAULT_RULES).length, JSON.stringify(path)).toBe(1);
  });

  // Why: the worker sends no heartbeat while it matches, and its other work is given up after 30 seconds without one.
  it("many rules on a large change take little time", () => {
    const folder = "packages/features/source/activities/host/workspace-tools/generated";
    const paths = Array.from({ length: 5000 }, (_, i) => `${folder}/group-${i % 100}/deeper/folder/name-${i}.test.ts`);
    const rules = Array.from({ length: 1000 }, (_, i) => `**/source/**/zone-${i}/**`);
    const hit = { path: "source/zone-7/a.ts", rule: "**/source/**/zone-7/**" };
    const before = process.cpuUsage();
    expect(matchProtected([...paths, hit.path], rules)).toStrictEqual([hit]);
    const seconds = process.cpuUsage(before).user / 1e6;
    expect(seconds < 3, `${seconds} s`).toBeTruthy();
  });
});
