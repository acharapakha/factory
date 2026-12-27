import assert from "node:assert/strict";
import { test } from "node:test";
import { foldLiteralRoot, foldPath, foldPlainPath, unsupportedGlobSyntax } from "../src/index.ts";

// Why: policy protects files by these rules, and delegation keeps two helpers out of the same file by them.
test("every spelling of the same path gets the same key", () => {
  for (const [a, b] of [
    ["SRC/Auth.ts", "src/auth.ts"],
    ["caf\u00e9", "cafe\u0301"],
    ["Stra\u00dfe", "STRASSE"],
    ["\uff53\uff52\uff43", "src"],
  ] as const)
    assert.equal(foldPath(a), foldPath(b), a);
});

test("a path that isn't plain, or stops being so when folded, has no key", () => {
  assert.equal(foldPlainPath("Src/A.ts"), "src/a.ts");
  for (const path of ["", "/src", "a//b", "a/../b", "a\\b", "a\u0000", "\ud800", "\uff0e\uff0e/etc", "src\uff0fetc"])
    assert.equal(foldPlainPath(path), undefined, JSON.stringify(path));
});

test("a root is a literal path or a whole subtree, never another glob", () => {
  assert.equal(foldLiteralRoot("Src/**"), "src");
  for (const path of ["*.ts", "src/*/a", "C:/tmp", "a\u2028b", "src/\u202ea", "a/!(b)"])
    assert.equal(foldLiteralRoot(path), undefined, path);
  assert.equal(unsupportedGlobSyntax("src/**/a?.ts"), false);
  for (const path of ["{a,b}", "[ab]", "+(a)", " a", "a "]) assert.equal(unsupportedGlobSyntax(path), true, path);
});
