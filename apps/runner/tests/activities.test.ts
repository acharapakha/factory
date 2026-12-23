import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type ActivityName, activities } from "@acharapakha/factory-contracts/temporal";
import { parse } from "yaml";

/** What is still missing. An activity that gets registered moves to the other list. */
const MISSING: readonly ActivityName[] = [
  "session.pollQuota.v1",
  "session.provision.v1",
  "session.readJournal.v1",
  "session.runTurn.v1",
  "session.teardown.v1",
];
const REGISTERED: readonly ActivityName[] = [];

/** The activities that the features' charters let their workflows call on a host's queue. */
function declared(): string[] {
  const features = new URL("../../../packages/features/", import.meta.url);
  const calls = new Set<ActivityName>();
  for (const name of readdirSync(features)) {
    const file = new URL(`${name}/CHARTER.md`, features);
    if (!existsSync(file)) continue;
    const charter = parse(readFileSync(file, "utf8").split(/^---$/m)[1] ?? "");
    for (const call of charter.workflow?.calls?.activities ?? []) calls.add(call);
  }
  return [...calls].filter((name) => activities[name].execution === "host").sort();
}

// Why: a workflow that calls an activity nobody answers waits for ever and says nothing. So the start is refused, with
// every missing name, and neither a new call nor a lost registration can go unseen.
test("the runner refuses to start and names exactly the called activities that are missing", () => {
  assert.deepEqual([...MISSING, ...REGISTERED].sort(), declared());
  const { status, stdout, stderr } = spawnSync(process.execPath, ["src/main.ts"], {
    cwd: new URL("../", import.meta.url),
    env: {
      FACTORY_HOST_ID: "mac-1",
      FACTORY_PROJECTS: "11111111-aaaa-4111-8111-111111111111",
      TEMPORAL_ADDRESS: "127.0.0.1:1",
    },
    encoding: "utf8",
  });
  assert.equal(status, 1);
  assert.equal(stdout, "");
  const [, names = ""] = /nothing answers on queue "run\.mac-1": (.*)/.exec(stderr) ?? [];
  assert.deepEqual(names.split(", ").sort(), [...MISSING].sort());
});
