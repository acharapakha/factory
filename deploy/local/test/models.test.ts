import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT } from "./home.ts";
import { factory } from "./launcher.ts";

const families = ["sol", "astra"];

// The models of this machine must reach setup and the runner alike, or a ticket would name a profile that nobody serves.
test("a full start gives every role the installed models, except under an open ticket", async () => {
  const f = await factory();
  const file = join(f.at.home, "project.yaml");
  const original = readFileSync(file, "utf8");
  const answers = (version: string) =>
    f.putJson("answers", {
      version: "0.179.0",
      leaks: [],
      account: version && { type: "chatgpt", email: "somebody@example.invalid" },
      models: {
        models: families.map((family) => ({
          slug: `gpt-${version || "6.0"}-${family}`,
          description: family,
          visibility: "list",
          priority: 1,
          tool_mode: "code_mode_only",
          base_instructions: "test",
          supported_reasoning_levels: [{ effort: "medium" }, { effort: "high" }],
          apply_patch_tool_type: null,
          experimental_supported_tools: [],
        })),
      },
    });
  const start = async (verb = "up") => {
    f.put("first-models", "");
    const up = await f.launch(verb);
    expect(!up.ended(), up.text()).toBeTruthy();
    expect(f.readiness().ready).toStrictEqual([PROJECT]);
    await up.stop();
    const profiles: Record<string, { model: string; modelClass: string }> = f.read("first-profiles");
    const given = readFileSync(join(f.root, "first-models"), "utf8");
    if (verb === "up" && given) expect(JSON.parse(given)).toStrictEqual(profiles);
    return Object.values(profiles)
      .map(({ model, modelClass }) => `${modelClass} ${model}`)
      .sort();
  };
  const now = (version: string) =>
    ["coding", "research", "review"].map((kind) => `${kind} gpt-${version}-${kind === "research" ? "astra" : "sol"}`);

  mkdirSync(join(f.env.HOME, ".codex"), { mode: 0o700 });
  const own = await start();
  expect(own.length).toBe(1);
  expect(!existsSync(join(f.at.home, "models.json"))).toBeTruthy();

  f.put(
    "bin/codex",
    `#!/bin/sh
exec '${process.execPath}' '${f.root}/packages/connectors/runtime-codex/tests/fake-codex.ts' '${f.root}/answers' "$@"\n`,
  );
  answers("6.1");
  const rows = f.rows();
  f.putJson("rows", [{ ...rows[0], openWork: true }]);
  expect(await start()).toStrictEqual(own);
  f.putJson("rows", rows);
  expect(await start()).toStrictEqual(now("6.1"));

  answers("6.2");
  f.putJson("rows", [{ ...rows[0], openWork: true }]);
  expect(await start()).toStrictEqual(now("6.1"));
  // A start whose setup fails must not change what a resume runs with.
  f.putJson("rows", rows);
  f.put("fail-first-setup", "");
  const failed = await f.launch("up");
  expect(failed.text()).toMatch(/gpt-6\.2-sol/);
  expect(failed.ended()).toBeTruthy();
  f.putJson("inventory", f.snapshot({ projectId: PROJECT }));
  f.put("mounted", "");
  expect(await start("resume")).toStrictEqual(now("6.1"));
  f.remove("mounted");
  expect(await start()).toStrictEqual(now("6.2"));
  answers("");
  expect(await start()).toStrictEqual(now("6.2"));
  expect(readFileSync(file, "utf8")).toBe(original);

  const chosen = original.replace("settings:\n", "settings:\n  project.bindings.{role}: {lead: {chain: [main]}}\n");
  writeFileSync(file, chosen);
  expect(await start()).toStrictEqual(own);

  const none = original.replace(/^(provider|profileId|model|effort): .*\n/gm, "");
  expect(none).not.toBe(original);
  writeFileSync(file, none);
  answers("6.3");
  expect(await start()).toStrictEqual(now("6.3"));
  expect(readFileSync(join(f.root, "first-models"), "utf8")).not.toBe("");

  writeFileSync(join(f.at.home, "models.json"), "{}");
  const refused = await f.launch("up");
  expect(refused.text()).toMatch(/models\.json can't be read\. Remove it/);
});
