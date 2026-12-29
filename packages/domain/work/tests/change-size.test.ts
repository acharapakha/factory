import { describe, expect, it } from "bun:test";
import { changeSize, isBigChange } from "../src/index.ts";

const files = (...paths: [path: string, additions: number][]) =>
  paths.map(([path, additions]) => ({ path, additions }));

describe("change size", () => {
  // Why: the number of reviewers follows from it. Tests and generated files must not make a small change a big one.
  it("a change is big from more than 600 source lines or three parts on", () => {
    expect(isBigChange(files(["apps/web/src/a.ts", 600], ["packages/ui/b.ts", 0]))).toBe(false);
    expect(isBigChange(files(["apps/web/src/a.ts", 601]))).toBe(true);
    expect(isBigChange(files(["apps/web/a.ts", 1], ["packages/ui/b.ts", 1], ["README.md", 1]))).toBe(true);
    const uncounted = files(
      ["packages/a/tests/x.ts", 900],
      ["test/x.ts", 900],
      ["src/x.spec.ts", 900],
      ["packages/b/src/generated/x.ts", 900],
      ["packages/c/x.generated.ts", 900],
      ["pnpm-lock.yaml", 900],
      ["packages/d/x.snap", 900],
    );
    expect(changeSize([...uncounted, ...files(["src/latest/contest.ts", 2])])).toStrictEqual({
      added: 2,
      parts: ["src/latest"],
    });
  });
});
