import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

// The desk and dispatch must see the same grant, including workers that received none.
test("the worker passes its review switch to the approval request", () => {
  const script = `
    import { approvalDeps } from "./src/bindings/activities.ts";
    const switches = [{ reviewApproval: true }, { reviewApproval: false }, {}];
    console.log(JSON.stringify(switches.map(options => approvalDeps(options).reviewApproval)));
  `;
  const result = execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.deepEqual(JSON.parse(result), [true, false, false]);
});
