import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

// The desk and dispatch must see the same grant, including workers that received none.
test("the worker passes its review switch to the approval request", () => {
  const script = `
    import { approvalDeps } from "./src/bindings/activities.ts";
    const criticalPaths = ["infra/**"];
    const switches = [{ reviewApproval: true, criticalPaths }, { reviewApproval: false, criticalPaths }, { criticalPaths }];
    console.log(JSON.stringify(switches.map(options => approvalDeps(options).reviewApproval)));
  `;
  const result = execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(result), [{ criticalPaths: ["infra/**"] }, false, false]);
});
