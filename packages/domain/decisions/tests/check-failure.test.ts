import { describe, expect, it } from "bun:test";
import { classifyCheckFailure } from "../src/index.ts";

const failed = {
  workflowId: 5,
  runId: 11,
  attempt: 2,
  jobId: 41,
  appId: 7,
  name: "package (api) / test",
  conclusion: "failure",
};
const passed = { ...failed, runId: 12, jobId: 42, conclusion: "success" };

describe("check failure", () => {
  it("polls of the same job count once, even when the first observation is on a rerun", () => {
    expect(classifyCheckFailure([failed, { ...failed }], [passed, { ...passed }])).toBe("single_failure");
    const earlier = { ...failed, attempt: 1, jobId: 40 };
    expect(classifyCheckFailure([failed, earlier, failed], [passed])).toBe("repeated_failure");
  });

  it("only distinct attempts of the same workflow run and exact matrix job can repeat a failure", () => {
    for (const change of [
      { attempt: 2 },
      { jobId: failed.jobId },
      { workflowId: 6 },
      { runId: 13 },
      { appId: 8 },
      { name: "package [api] / test" },
    ]) {
      const other = { ...failed, attempt: 1, jobId: 40, ...change };
      expect(classifyCheckFailure([failed, other], [passed]), JSON.stringify(change)).toBe("ci_evidence_changed");
    }
  });

  it("a job that ran on the base needs one passing execution there", () => {
    expect(classifyCheckFailure([failed], [{ ...passed, conclusion: "failure" }])).toBe("ci_base_failed");
    expect(classifyCheckFailure([failed], []), "it never ran there").toBe("single_failure");
    for (const base of [
      [passed, { ...passed, jobId: 43 }],
      [passed, { ...passed, attempt: 1, jobId: 43 }],
      [passed, { ...passed, conclusion: "failure" }],
      [{ ...passed, name: "package (web) / test" }],
      [{ ...passed, workflowId: 6 }],
      [{ ...passed, runId: failed.runId }],
      [{ ...passed, jobId: failed.jobId }],
      [{ ...passed, conclusion: "skipped" }],
    ])
      expect(classifyCheckFailure([failed], base), JSON.stringify(base)).toBe("ci_base_unknown");
  });

  it("a success or an unsupported result alongside a failure stops correction", () => {
    for (const [conclusion, reason] of [
      ["success", "ci_evidence_changed"],
      ["cancelled", "ci_cancelled"],
      ["timed_out", "ci_timed_out"],
      ["startup_failure", "ci_startup_failure"],
      ["neutral", "ci_evidence_unsupported"],
    ] as const) {
      const later = { ...failed, jobId: 43, attempt: 3, conclusion };
      expect(classifyCheckFailure([failed, later], [passed])).toBe(reason);
    }
  });

  it("an incomplete execution cannot establish a failure or a passing base", () => {
    expect(classifyCheckFailure([], [passed])).toBe("ci_evidence_changed");
    for (const change of [{ runId: 0 }, { attempt: -1 }, { jobId: Number.MAX_SAFE_INTEGER + 1 }, { name: "" }]) {
      expect(classifyCheckFailure([{ ...failed, ...change }], [passed])).toBe("ci_evidence_changed");
      expect(classifyCheckFailure([failed], [{ ...passed, ...change }])).toBe("ci_base_unknown");
    }
  });
});
