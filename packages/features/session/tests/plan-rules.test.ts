import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPlanTitle, PLAN_RULES } from "../src/activities/index.ts";

test("the plan rules are the text of PLAN.md", () => {
  const plan = readFileSync(new URL("../../../connectors/linear-agent/PLAN.md", import.meta.url), "utf8");
  const [, text] = plan.split("## The text for the research ticket\n");
  assert.equal(PLAN_RULES.join("\n"), text?.trim());
});

test("only a title that starts with Plan: asks for a plan", () => {
  assert.equal(isPlanTitle("Plan: x"), true);
  for (const title of ["plan: x", "A Plan: x", undefined]) assert.equal(isPlanTitle(title), false, String(title));
});
