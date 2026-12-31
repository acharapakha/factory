import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { githubReadGuide } from "@acharapakha/factory-connectors/github";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ActivityName, activities } from "@acharapakha/factory-contracts/temporal";
import { parse } from "yaml";
import { calledActivities, ownParts, planPublication } from "../src/bindings/activities.ts";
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
  // Why: anybody who reads the log would learn the name of a private skill.
  it("an own skill that can't be used is reported without its name", async () => {
    const root = await mkdtemp(join(tmpdir(), "own-parts-"));
    try {
      await mkdir(join(root, "skills", "secret-client"), { recursive: true });
      const lines: string[] = [];
      const own = ownParts(root, (line) => void lines.push(line));
      await expect(own.ownSkills(() => false)).rejects.toThrow("secret-client");
      expect(lines).toHaveLength(1);
      expect(lines[0]).toStartWith("An own skill can't be used.");
      expect(lines[0]).not.toContain("secret-client");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // Why: a workflow that calls an activity nobody answers waits for ever and says nothing. The worker refuses to start
  // while a name on its list has no entry, so a call that the list doesn't have would be the one that is never noticed.
  it("the worker's list holds exactly what the features' workflows call", () => {
    expect(calledActivities).toEqual(declared());
  });

  it("uses only the ready receipt or refusal for the current plan digest", async () => {
    const dataRoot = await mkdtemp(join(tmpdir(), "plan-receipt-"));
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    if (!validateProjectId(projectId)) expect.unreachable();
    const dir = join(dataRoot, "plans", projectId);
    const reportDigest = digest("current plan");
    const read = () => planPublication({ dataRoot, projectId }, "item-plan", reportDigest);
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const file = join(dir, "item-plan.json");
      const write = (value: object) => writeFile(file, JSON.stringify(value), { mode: 0o600 });
      expect(await read()).toBe("pending");
      await write({ state: "refused", reportDigest: digest("earlier plan"), reason: "invalid_ticket_list" });
      expect(await read()).toBe("pending");
      await write({ state: "refused", reportDigest, reason: "invalid_ticket_list" });
      expect(await read()).toBe("plan_ticket_list_invalid");
      await write({ state: "refused", reportDigest, reason: "quarantined", detail: "private details" });
      expect(await read()).toBe("plan_tickets_quarantined");
      const approved = { state: "published", review: { state: "passed", digest: reportDigest } };
      await write(approved);
      expect(await read()).toBe("pending");
      await write({ ...approved, ready: true });
      expect(await read()).toBe("ready");
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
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
