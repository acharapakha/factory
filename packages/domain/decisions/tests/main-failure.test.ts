import { describe, expect, it } from "bun:test";
import { classifyMainFailure } from "../src/index.ts";

const failed = { appId: 1, workflowId: 2, runId: 4, attempt: 1, jobId: 10, name: "release", conclusion: "failure" };
const passed = { ...failed, runId: 3, jobId: 9, conclusion: "success" };

describe("main failure", () => {
  it("one failure after a pass could be chance, even if seen twice", () => {
    expect(classifyMainFailure([failed, failed], [passed])).toBe("maybe_chance");
  });

  it("missing or unrelated evidence cannot explain the merge", () => {
    expect(classifyMainFailure([failed], [])).toBe("unknown");
    expect(classifyMainFailure([failed], [{ ...passed, name: "build" }])).toBe("unknown");
    expect(classifyMainFailure([failed], [{ ...passed, runId: failed.runId }])).toBe("unknown");
  });

  // A job that runs only on the target branch can break even though the pull request passed.
  it("two failed attempts implicate the first merge and the next merge inherits the failure", () => {
    const again = { ...failed, attempt: 2, jobId: 11 };
    const next = { ...failed, runId: 5, jobId: 12 };
    expect(classifyMainFailure([again, failed], [passed])).toBe("caused_here");
    expect(classifyMainFailure([next], [again])).toBe("broken_before");
  });
});
