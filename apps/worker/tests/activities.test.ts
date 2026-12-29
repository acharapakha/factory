import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";
import { type ActivityName, activities } from "@acharapakha/factory-contracts/temporal";
import { parse } from "yaml";
import { calledActivities } from "../src/bindings/activities.ts";
import { stepReader } from "../src/bindings/service.ts";
import { snapshot } from "./fixtures.ts";

const isActivity = (name: unknown): name is ActivityName => typeof name === "string" && Object.hasOwn(activities, name);

/** The activities that the features' charters let their workflows call on the control queue. */
function declared(): ActivityName[] {
  const features = new URL("../../../packages/features/", import.meta.url);
  const calls = new Set<ActivityName>();
  for (const name of readdirSync(features)) {
    const file = new URL(`${name}/CHARTER.md`, features);
    if (!existsSync(file)) continue;
    const charter: unknown = parse(readFileSync(file, "utf8").split(/^---$/m)[1] ?? "");
    if (!charter || typeof charter !== "object" || !("workflow" in charter)) continue;
    const { workflow } = charter;
    if (!workflow || typeof workflow !== "object" || !("calls" in workflow)) continue;
    const listed = workflow.calls;
    if (!listed || typeof listed !== "object" || !("activities" in listed)) continue;
    if (!Array.isArray(listed.activities)) throw new Error(name);
    for (const call of listed.activities) {
      if (!isActivity(call)) throw new Error(name);
      calls.add(call);
    }
  }
  return [...calls].filter((name) => activities[name].execution === "control").sort();
}

describe("activities", () => {
  // Why: a workflow that calls an activity nobody answers waits for ever and says nothing. The worker refuses to start
  // while a name on its list has no entry, so a call that the list doesn't have would be the one that is never noticed.
  it("the worker's list holds exactly what the features' workflows call", () => {
    expect(calledActivities).toEqual(declared());
  });

  // Projects without an owner layer still need the default reminders.
  it("a settings snapshot supplies step reminders without an owner settings layer", () => {
    const guide = githubReadGuide({
      hostname: "github.com",
      account: "reader",
      repo: { owner: "example", name: "shop" },
    });
    expect(
      stepReader(guide, "shop", {
        digest: "setup",
        snapshot: { ...snapshot, values: { ...snapshot.values, "human_step.remind_schedule": ["1h"] } },
      })?.reminders,
    ).toEqual(["1h"]);
  });
});
