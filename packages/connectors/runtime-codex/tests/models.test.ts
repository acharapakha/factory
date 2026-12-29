import assert from "node:assert/strict";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { codexProvider } from "@acharapakha/factory-connectors/runtime-codex";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { install, MODEL } from "./fake.ts";

const entry = (slug: string, priority: number, more = {}) => ({
  ...MODEL,
  slug,
  priority,
  visibility: "list",
  description: `About ${slug}`,
  supported_reasoning_levels: ["low", "medium", "high"].map((effort) => ({ effort })),
  ...more,
});

function installed(t: TestContext) {
  const fake = install();
  t.after(() => fake.dispose());
  const models = [
    entry("gpt-5-sol", 3),
    entry("gpt-6-sol", 2),
    entry("gpt-7-sol", 1, { visibility: "hide" }),
    entry("gpt-6-astra", 1),
    entry("gpt-6-luna", 4),
    entry("gpt-6-other", 0),
  ];
  const primary = { usedPercent: 50, windowDurationMins: 300 };
  const frame = { result: { ordinaryUsageAllowed: true, rateLimits: { primary } } };
  fake.set({
    scenario: "frames",
    list: [{ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "answer" } }],
    account: { type: "chatgpt" },
    models: { models },
    frame,
  });
  return {
    connector: codexProvider,
    env: { PATH: join(fake.root, "bin") },
    fake,
    failQuestion: () => fake.set({ scenario: "failed_exit" }),
    signOut: () => fake.set({ account: null, frame: undefined }),
  };
}

providerConformance("codex", installed);

test("each family gives its first model that the program shows", async (t) => {
  const { env } = installed(t);
  const models = await codexProvider.models(codexProvider.find(env) ?? "", t.signal);
  assert.deepEqual(
    models.map(({ model, tier }) => [model, tier]),
    [
      ["gpt-6-astra", "deep"],
      ["gpt-6-sol", "strong"],
      ["gpt-6-luna", "fast"],
    ],
  );
});

// Why: a key bills each token beyond the plan.
test("a login with an API key joins no pool", async (t) => {
  const { env, fake } = installed(t);
  fake.set({ account: { type: "apiKey" } });
  await assert.rejects(codexProvider.models(codexProvider.find(env) ?? "", t.signal), { reason: "login_missing" });
});

// Why: discovery starts a program that the owner never named, so nobody else may be able to change it.
test("a program that others can write to is never started", async (t) => {
  const { env, fake } = installed(t);
  const program = codexProvider.find(env) ?? "";
  chmodSync(program, 0o777);
  await assert.rejects(codexProvider.models(program, t.signal), { reason: "program_path_invalid" });
  assert.equal(fake.allLaunches().length, 0);
});

// Why: the question contains ticket text and runs with no tools or run identity.
test("a question uses an ephemeral closed catalogue and sends text on stdin", async (t) => {
  const { env, fake } = installed(t);
  const question = { rules: "Private rules", text: "Private ticket text" };
  assert.equal(await codexProvider.ask?.(codexProvider.find(env) ?? "", question, 10_000, t.signal), "answer");
  const [launch] = fake.launches();
  assert.ok(launch);
  assert.equal(launch.args[launch.args.indexOf("--model") + 1], "gpt-6-luna");
  for (const arg of ["--ephemeral", "--ignore-user-config", "--ignore-rules", "shell_tool", 'web_search="disabled"'])
    assert.ok(launch.args.includes(arg), arg);
  assert.equal(launch.args[launch.args.indexOf("code_mode_host") - 1], "--disable");
  assert.ok(!launch.args.some((arg) => /mcp_servers|Private/.test(arg)));
  assert.equal(launch.env.FACTORY_RUN_TOKEN, undefined);
  const given = fake.given();
  assert.equal(given.input, question.text);
  assert.ok(given.instructions.includes(question.rules));
  assert.deepEqual(JSON.parse(given.catalogue).models, [
    {
      ...entry("gpt-6-luna", 4),
      apply_patch_tool_type: null,
      experimental_supported_tools: [],
      input_modalities: ["text"],
      default_service_tier: null,
    },
  ]);
  assert.equal(existsSync(launch.cwd), false);
});
