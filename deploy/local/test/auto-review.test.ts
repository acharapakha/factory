import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readProjectYaml } from "../../../packages/features/projects/src/project-yaml.ts";
import { PROJECT } from "./home.ts";
import { factory } from "./launcher.ts";

const model = "codex-fixture";
const bindings = "project.bindings.{role}";
const read = (file: string) => readFileSync(file, "utf8");

async function fixture(t: TestContext) {
  const f = await factory(t);
  const file = join(f.at.home, "project.yaml");
  const original = read(file);
  mkdirSync(join(f.env.HOME, ".codex"), { mode: 0o700 });
  const install = (signedIn = true) => {
    // The test's program is first on PATH. With none, keep the harness's explicit missing path.
    Reflect.deleteProperty(f.env, "FACTORY_CODEX_PROGRAM");
    f.put(
      "bin/codex",
      `#!/bin/sh
exec '${process.execPath}' '${f.root}/packages/connectors/runtime-codex/tests/fake-codex.ts' '${f.root}/answers' "$@"\n`,
    );
    f.putJson("answers", {
      version: "0.179.0",
      leaks: [],
      account: signedIn ? { type: "chatgpt" } : null,
      models: {
        models: [
          {
            slug: model,
            visibility: "list",
            priority: 1,
            tool_mode: "code_mode_only",
            base_instructions: "test",
            supported_reasoning_levels: [{ effort: "medium" }],
            apply_patch_tool_type: null,
            experimental_supported_tools: [],
          },
        ],
      },
    });
  };
  const start = async () => {
    const up = await f.launch();
    assert.ok(!up.ended(), up.text());
    assert.deepEqual(f.readiness().ready, [PROJECT]);
    await up.stop();
    return up.text();
  };
  const parsed = () => {
    const result = readProjectYaml(read(file));
    assert.ok(result.ok);
    return result.value.doc.toJS();
  };
  return { ...f, start, file, original, install, parsed };
}

test("setup and runner agree on both roles and a second start writes nothing", async (t) => {
  const f = await fixture(t);
  f.install();
  const text = await f.start();
  assert.match(text, /Codex writes and reviews .*codex-fixture/);
  const project = f.parsed();
  const [writer = "", reviewer = ""] = Object.keys(project.profiles);
  assert.match(writer, /^codex-write-[a-f0-9]{8}$/);
  assert.match(reviewer, /^codex-review-[a-f0-9]{8}$/);
  assert.equal(project.projectId, PROJECT);
  assert.equal(project.profileId, "main");
  assert.equal(project.workType, "ticket_with_review");
  assert.deepEqual(project.settings[bindings], {
    lead: { chain: ["main", writer] },
    validator: { chain: [reviewer, "main-review"], distinct_provider_from: "lead" },
  });
  const codex = { provider: "codex", model, effort: "medium" };
  assert.deepEqual(project.profiles, {
    [writer]: { ...codex, modelClass: "coding" },
    [reviewer]: { ...codex, modelClass: "review" },
  });
  assert.ok(read(f.file).includes("# The Linear teams"));
  for (const id of [writer, reviewer]) assert.deepEqual(f.read("first-profiles")[id], project.profiles[id]);
  const before = statSync(f.file).mtimeMs;
  const calls = f.lines("answers.launches").length;
  await f.start();
  assert.equal(statSync(f.file).mtimeMs, before);
  assert.equal(f.lines("answers.launches").length, calls);
});

test("no program, sign-out, open ticket and chosen roles leave settings alone", async (t) => {
  const f = await fixture(t);
  assert.match(await f.start(), /Codex.*not installed/);
  assert.equal(read(f.file), f.original);
  f.install(false);
  assert.match(await f.start(), /Codex.*signed/);
  assert.equal(read(f.file), f.original);
  f.install();
  const launches = f.lines("answers.launches").length;
  const rows = f.rows();
  f.putJson("rows", [{ ...rows[0], ticket: "open" }]);
  assert.match(await f.start(), /Codex.*ticket/);
  assert.equal(read(f.file), f.original);
  assert.equal(f.lines("answers.launches").length, launches);
  f.putJson("rows", rows);
  const chosen = f.original.replace("settings:\n", "settings:\n  project.bindings.{role}: {lead: {chain: [main]}}\n");
  for (const text of [chosen, `${f.original}\nprofiles: {}\n`]) {
    writeFileSync(f.file, text);
    await f.start();
    assert.equal(read(f.file), text);
  }
  assert.equal(f.lines("answers.launches").length, launches);
});

test("a failed setup restores the original file and retries without Codex", async (t) => {
  const f = await fixture(t);
  f.install();
  f.put("fail-review", "");
  assert.match(await f.start(), /Setup with Codex failed.*Restored/);
  assert.equal(read(f.file), f.original);
  assert.deepEqual(
    f.lines("first-setup").map((line) => JSON.parse(line).review),
    [true, false],
  );
});
