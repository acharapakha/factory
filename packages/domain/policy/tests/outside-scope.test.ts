import { describe, expect, it } from "bun:test";
import * as policy from "../src/index.ts";

describe("outside scope", () => {
  // Why: an unreadable path could name anything, so no scope may cover it.
  it("outsideScope returns unreadable paths even under a catch-all glob", () => {
    const paths = ["/src/x", "src/../x", "src//x", "src\\x", "src/\u0000x", "src/\ud800"];
    expect(policy.outsideScope(paths, ["**"])).toStrictEqual(paths);
    for (const path of paths)
      expect(policy.matchProtected([path], ["**"])).toStrictEqual([{ path, unnormalized: true }]);
  });

  // Why: a glob we cannot read must grant nothing, and must not spoil a readable one beside it.
  it("outsideScope ignores unsupported and malformed globs", () => {
    const path = "src/x";
    for (const rule of ["src/[xy]", "src/{x,y}", "src/@(x|y)", "!other", "/src/**", "src/** "]) {
      expect(policy.outsideScope([path], [rule]), rule).toStrictEqual([path]);
      expect(policy.matchProtected([path], [rule]), rule).toStrictEqual([{ path, rule }]);
    }
    expect(policy.outsideScope([path], ["src/[xy]", "src/*"])).toStrictEqual([]);
  });

  // Why: no declared scope means nothing was permitted.
  it("outsideScope returns every path in input order when scope is empty", () => {
    const paths = ["z.ts", "a.ts", "z.ts"];
    expect(policy.outsideScope(paths, [])).toStrictEqual(paths);
    expect(policy.matchProtected(paths, ["**"]).map(({ path }) => path)).toStrictEqual(paths);
  });

  // Why: folding case would permit a different file on a case-sensitive disk.
  it("outsideScope matches case exactly", () => {
    const rule = "src/**";
    expect(policy.outsideScope(["src/x", "SRC/x"], [rule])).toStrictEqual(["SRC/x"]);
    expect(policy.matchProtected(["SRC/x"], [rule])).toStrictEqual([{ path: "SRC/x", rule }]);
  });

  // Why: folding Unicode would permit a different file that only looks the same.
  it("outsideScope keeps distinct Unicode spellings", () => {
    const rule = "src/caf\u00e9.ts";
    const variants = ["src/cafe\u0301.ts", "src/\uff43af\u00e9.ts"];
    expect(policy.outsideScope([rule, ...variants], [rule])).toStrictEqual(variants);
    expect(policy.matchProtected(variants, [rule])).toStrictEqual(variants.map((path) => ({ path, rule })));
  });

  // Why: `*` and `?` must stay inside one folder, and `**/` must not turn into a suffix match.
  it("outsideScope supports *, ** and ? on exact code points", () => {
    const inside = ["src/x.ts", "docs/index.md", "docs/a/b/index.md", "v\ud83d\ude00/x", "v\u00df/x"];
    const outside = ["src/a/x.ts", "docs/a/index.md.bak", "vss/x", "ve\u0301/x", "v/a/x"];
    expect(policy.outsideScope([...inside, ...outside], ["src/*.ts", "docs/**/index.md", "v?/x"])).toStrictEqual(
      outside,
    );
  });

  // Why: a scope permits, so a glob may cover only what it plainly says. A wider reading is safe for a protected path only.
  it("outsideScope reads ** as whole segments, below its folder", () => {
    expect(policy.outsideScope(["src", "src/x", "src/a/b"], ["src/**"])).toStrictEqual(["src"]);
    for (const [path, glob] of [
      ["ab", "a**/b"],
      ["src2/x", "src**"],
      ["a/b/c", "a/***"],
    ] as const)
      expect(policy.outsideScope([path], [glob]), glob).toStrictEqual([path]);
    expect(policy.outsideScope(["x", "a/b", "a/x/y/b"], ["**/x", "a/**/b"])).toStrictEqual([]);
    expect(policy.matchProtected(["src"], ["src/**"])).toStrictEqual([{ path: "src", rule: "src/**" }]);
  });

  // Why: a lookalike of `/`, `\` or `..` may become the real one in a later step, so `*` would have crossed a folder.
  it("outsideScope refuses a path or glob whose normalized form changes its folders", () => {
    for (const [path, glob] of [
      ["src/a\uff0fb.ts", "src/*.ts"],
      ["src/\uff0e\uff0e/secret.ts", "src/*/*"],
      ["src/a\uff3cb.ts", "src/*.ts"],
      ["src/v\u2100.ts", "src/*.ts"],
      ["src/a\uff0fb.ts", "src/a\uff0f*.ts"],
    ] as const)
      expect(policy.outsideScope([path], [glob]), `${path} ${glob}`).toStrictEqual([path]);
    expect(policy.outsideScope(["src/a.ts"], ["src/a\uff0f*.ts", "src/*.ts"])).toStrictEqual([]);
  });
});
