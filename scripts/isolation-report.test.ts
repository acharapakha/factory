import { describe, expect, it } from "bun:test";
import { required } from "@acharapakha/factory-testkit/isolation-manifest";
import { isolationReport } from "./isolation-report.ts";

const escaped = (name: string) => name.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
const passed = required.map((name) => `<testcase name="${escaped(name)}" />`);
const run = (...cases: string[]) => `<testsuites><testsuite>${cases.join("\n")}</testsuite></testsuites>\n`;
const [first = "", ...others] = passed;
const open = first.replace(" />", ">");

describe("isolation report", () => {
  // Why: a green test run can have left out a required proof, and the merge would then rest on nothing.
  it.each([
    ["every proof passed", run(...passed), true, "PASSED"],
    ["one is missing", run(...others), false, "MISSING"],
    ["one was left out", run(`${open}<skipped /></testcase>`, ...others), false, "SKIPPED"],
    ["one failed", run(`${open}<failure message="no">no</failure></testcase>`, ...others), false, "FAILED"],
    ["one ran twice", run(first, ...passed), false, "DUPLICATE"],
    ["another test failed", run(...passed, '<testcase name="x"><failure /></testcase>'), false, "PASSED"],
    ["another test was left out", run(...passed, '<testcase name="x"><skipped /></testcase>'), false, "PASSED"],
    ["the file ends early", run(...passed).slice(0, -20), false, "PASSED"],
  ])("the isolation report: %s", (_, xml, complete, outcome) => {
    const report = isolationReport(xml);
    expect(report.complete).toBe(complete);
    expect(report.lines[0]).toBe(`Isolation proof: ${outcome} — ${required[0]}`);
  });
});
