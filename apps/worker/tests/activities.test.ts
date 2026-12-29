import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type ActivityName, activities } from "@acharapakha/factory-contracts/temporal";
import { parse } from "yaml";

/** The activities that the features' charters let their workflows call on the control queue. */
function declared(): string[] {
  const features = new URL("../../../packages/features/", import.meta.url);
  const calls = new Set<ActivityName>();
  for (const name of readdirSync(features)) {
    const file = new URL(`${name}/CHARTER.md`, features);
    if (!existsSync(file)) continue;
    const charter = parse(readFileSync(file, "utf8").split(/^---$/m)[1] ?? "");
    for (const call of charter.workflow?.calls?.activities ?? []) calls.add(call);
  }
  return [...calls].filter((name) => activities[name].execution === "control").sort();
}

// Why: a workflow that calls an activity nobody answers waits for ever and says nothing. The worker refuses to start
// while a name on its list has no entry, so a call that the list doesn't have would be the one that is never noticed.
test("the worker's list holds exactly what the features' workflows call", () => {
  const list = 'import { calledActivities } from "./src/bindings/activities.ts"; console.log(calledActivities.join())';
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", list], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.deepEqual(stdout.trim().split(","), declared(), stderr);
});

test("a settings snapshot supplies step reminders without an owner settings layer", () => {
  const read = `
    import { githubReadGuide } from "@acharapakha/factory-connectors/github";
    import { stepReader } from "./src/bindings/service.ts";
    const place = { hostname: "github.com", account: "reader", repo: { owner: "example", name: "shop" } };
    const snapshot = { values: { "human_step.remind_schedule": ["1h"] } };
    const reader = stepReader(githubReadGuide(place), "shop", { digest: "setup", snapshot });
    console.log(JSON.stringify(reader?.reminders));
  `;
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", read], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(stdout.trim(), '["1h"]', stderr);
});
