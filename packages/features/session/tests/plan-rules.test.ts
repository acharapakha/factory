import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { isPlanTitle, PLAN_RULES } from "../src/activities/index.ts";

describe("plan rules", () => {
  it("the plan rules are the text of PLAN.md", () => {
    const plan = readFileSync(new URL("../../../connectors/linear-agent/PLAN.md", import.meta.url), "utf8");
    const [, text] = plan.split("## The text for the research ticket\n");
    expect<unknown>(PLAN_RULES.join("\n")).toBe(text?.trim());
  });

  it("only a title that starts with Plan: asks for a plan", () => {
    expect(isPlanTitle("Plan: x")).toBe(true);
    for (const title of ["plan: x", "A Plan: x", undefined]) expect(isPlanTitle(title), String(title)).toBe(false);
  });
});
