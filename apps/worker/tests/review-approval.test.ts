import { describe, expect, it } from "bun:test";
import { approvalDeps } from "../src/bindings/activities.ts";
import { approverStillCounts } from "../src/bindings/critical.ts";
import { ids, service } from "./fixtures.ts";

describe("review approval", () => {
  // The desk and dispatch must enforce the same project grant and critical paths.
  it("the worker passes its review switch to the approval request", () => {
    const criticalPaths = ["infra/**"];
    const options = { criticalPaths, context: { projectId: ids.projectId }, build: "build", service, report: () => {} };
    expect(approvalDeps(options).reviewApproval).toBe(false);
    expect(approvalDeps({ ...options, reviewApproval: false }).reviewApproval).toBe(false);
    expect(approvalDeps({ ...options, reviewApproval: true }).reviewApproval).toEqual({ criticalPaths });
  });

  // Delegated decisions expire with their grant. Missing identities can never approve.
  it("distinguishes direct and delegated approvals", () => {
    expect(approverStillCounts(null, true)).toBe(false);
    expect(approverStillCounts({ ...service, kind: "human" }, false)).toBe(true);
    for (const allowed of [false, true])
      expect(approverStillCounts({ ...service, via: "agent-review" }, allowed)).toBe(allowed);
  });
});
