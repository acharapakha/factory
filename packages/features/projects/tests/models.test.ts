import { describe, expect, it } from "bun:test";
import type { PoolModel } from "@acharapakha/factory-ports/worker-runtime";
import { modelProfiles, parseWorkerProfiles } from "../src/api/index.ts";

const model = (name: string, tier: PoolModel["tier"], strengths: PoolModel["strengths"], beyondPlan = false) => ({
  model: name,
  effort: "high",
  tier,
  strengths,
  description: "",
  beyondPlan,
});
const claude = {
  id: "claude",
  models: [
    model("deep-1", "deep", ["research"], true),
    model("strong-1", "strong", ["coding", "review"]),
    model("fast-1", "fast", []),
  ],
};
const codex = {
  id: "codex",
  models: [model("deep-2", "deep", ["research"]), model("strong-2", "strong", ["coding", "review"])],
};
const chosen = (found: Parameters<typeof modelProfiles>[0]) =>
  Object.values(modelProfiles(found)).map((p) => `${p.modelClass}: ${p.provider} ${p.model}`);

describe("models", () => {
  it("every provider offers one model for each kind of work, and none beyond the plan", () => {
    expect(chosen([claude, codex])).toStrictEqual([
      "coding: claude strong-1",
      "coding: codex strong-2",
      "review: claude strong-1",
      "review: codex strong-2",
      "research: codex deep-2",
    ]);
    expect(chosen([claude])).toStrictEqual([
      "coding: claude strong-1",
      "review: claude strong-1",
      "research: claude strong-1",
    ]);
    expect(chosen([])).toStrictEqual([]);
  });

  it("the same model keeps its profile name, and what one program hands over the next one reads", () => {
    const profiles = modelProfiles([claude, codex]);
    expect(Object.keys(modelProfiles([codex, claude])).sort()).toStrictEqual(Object.keys(profiles).sort());
    expect(parseWorkerProfiles(JSON.stringify(profiles))).toStrictEqual(profiles);
    for (const text of ["", "{}", "null", '{"a":{"provider":"claude"}}'])
      expect(parseWorkerProfiles(text)).toBe(undefined);
  });
});
