import { describe, expect, it } from "bun:test";
import { foldLiteralRoot, foldPath, foldPlainPath, unsupportedGlobSyntax } from "../src/index.ts";

describe("paths", () => {
  // Why: policy protects files by these rules, and delegation keeps two helpers out of the same file by them.
  it("every spelling of the same path gets the same key", () => {
    for (const [a, b] of [
      ["SRC/Auth.ts", "src/auth.ts"],
      ["caf\u00e9", "cafe\u0301"],
      ["Stra\u00dfe", "STRASSE"],
      ["\uff53\uff52\uff43", "src"],
    ] as const)
      expect(foldPath(a), a).toBe(foldPath(b));
  });

  // Why: Normalization must never turn an ambiguous path into an authorized one.
  it("a path that isn't plain, or stops being so when folded, has no key", () => {
    expect(foldPlainPath("Src/A.ts")).toBe("src/a.ts");
    for (const path of ["", "/src", "a//b", "a/../b", "a\\b", "a\u0000", "\ud800", "\uff0e\uff0e/etc", "src\uff0fetc"])
      expect(foldPlainPath(path), JSON.stringify(path)).toBe(undefined);
  });

  // Why: A literal grant must not expand through wildcard syntax.
  it("a root is a literal path or a whole subtree, never another glob", () => {
    expect(foldLiteralRoot("Src/**")).toBe("src");
    for (const path of ["*.ts", "src/*/a", "C:/tmp", "a\u2028b", "src/\u202ea", "a/!(b)"])
      expect(foldLiteralRoot(path), path).toBe(undefined);
    expect(unsupportedGlobSyntax("src/**/a?.ts")).toBe(false);
    for (const path of ["{a,b}", "[ab]", "+(a)", " a", "a "]) expect(unsupportedGlobSyntax(path), path).toBe(true);
  });
});
