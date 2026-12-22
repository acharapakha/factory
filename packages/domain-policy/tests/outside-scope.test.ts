import assert from "node:assert/strict";
import { test } from "node:test";
import * as policy from "../src/index.ts";

test("outsideScope returns unreadable paths even under a catch-all glob", () => {
  const paths = ["/src/x", "src/../x", "src//x", "src\\x", "src/\u0000x", "src/\ud800"];
  assert.deepEqual(policy.outsideScope(paths, ["**"]), paths);
  for (const path of paths) assert.deepEqual(policy.matchProtected([path], ["**"]), [{ path, unnormalized: true }]);
});

test("outsideScope ignores unsupported and malformed globs", () => {
  const path = "src/x";
  for (const rule of ["src/[xy]", "src/{x,y}", "src/@(x|y)", "!other", "/src/**", "src/** "]) {
    assert.deepEqual(policy.outsideScope([path], [rule]), [path], rule);
    assert.deepEqual(policy.matchProtected([path], [rule]), [{ path, rule }], rule);
  }
  assert.deepEqual(policy.outsideScope([path], ["src/[xy]", "src/*"]), []);
});

test("outsideScope returns every path in input order when scope is empty", () => {
  const paths = ["z.ts", "a.ts", "z.ts"];
  assert.deepEqual(policy.outsideScope(paths, []), paths);
  assert.deepEqual(
    policy.matchProtected(paths, ["**"]).map(({ path }) => path),
    paths,
  );
});

test("outsideScope matches case exactly", () => {
  const rule = "src/**";
  assert.deepEqual(policy.outsideScope(["src/x", "SRC/x"], [rule]), ["SRC/x"]);
  assert.deepEqual(policy.matchProtected(["SRC/x"], [rule]), [{ path: "SRC/x", rule }]);
});

test("outsideScope keeps distinct Unicode spellings", () => {
  const rule = "src/caf\u00e9.ts";
  const variants = ["src/cafe\u0301.ts", "src/\uff43af\u00e9.ts"];
  assert.deepEqual(policy.outsideScope([rule, ...variants], [rule]), variants);
  assert.deepEqual(
    policy.matchProtected(variants, [rule]),
    variants.map((path) => ({ path, rule })),
  );
});

test("outsideScope supports *, ** and ? on exact code points", () => {
  const inside = ["src/x.ts", "docs/index.md", "docs/a/b/index.md", "v\ud83d\ude00/x", "v\u00df/x"];
  const outside = ["src/a/x.ts", "docs/a/index.md.bak", "vss/x", "ve\u0301/x", "v/a/x"];
  assert.deepEqual(policy.outsideScope([...inside, ...outside], ["src/*.ts", "docs/**/index.md", "v?/x"]), outside);
});

// Why: a scope permits, so a glob may cover only what it plainly says. A wider reading is safe for a protected path only.
test("outsideScope reads ** as whole segments, below its folder", () => {
  assert.deepEqual(policy.outsideScope(["src", "src/x", "src/a/b"], ["src/**"]), ["src"]);
  for (const [path, glob] of [
    ["ab", "a**/b"],
    ["src2/x", "src**"],
    ["a/b/c", "a/***"],
  ] as const)
    assert.deepEqual(policy.outsideScope([path], [glob]), [path], glob);
  assert.deepEqual(policy.outsideScope(["x", "a/b", "a/x/y/b"], ["**/x", "a/**/b"]), []);
  assert.deepEqual(policy.matchProtected(["src"], ["src/**"]), [{ path: "src", rule: "src/**" }]);
});
