import { expect, onTestFinished, test } from "bun:test";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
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

function installed() {
  const fake = install();
  onTestFinished(() => fake.dispose());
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

test("each family gives its first model that the program shows", async () => {
  const { env } = installed();
  const models = await codexProvider.models(codexProvider.find(env) ?? "", new AbortController().signal);
  expect(models.map(({ model, tier }) => [model, tier])).toStrictEqual([
    ["gpt-6-astra", "deep"],
    ["gpt-6-sol", "strong"],
    ["gpt-6-luna", "fast"],
  ]);
});

// Why: a key bills each token beyond the plan.
test("a login with an API key joins no pool", async () => {
  const { env, fake } = installed();
  fake.set({ account: { type: "apiKey" } });
  await expect(codexProvider.models(codexProvider.find(env) ?? "", new AbortController().signal)).rejects.toMatchObject(
    { reason: "login_missing" },
  );
});

// Why: discovery starts a program that the owner never named, so nobody else may be able to change it.
test("a program that others can write to is never started", async () => {
  const { env, fake } = installed();
  const program = codexProvider.find(env) ?? "";
  chmodSync(program, 0o777);
  await expect(codexProvider.models(program, new AbortController().signal)).rejects.toMatchObject({
    reason: "program_path_invalid",
  });
  if (fake.allLaunches().length !== 0) expect.unreachable();
});

// Why: the question contains ticket text and runs with no tools or run identity.
test("a question uses an ephemeral closed catalogue and sends text on stdin", async () => {
  const { env, fake } = installed();
  const question = { rules: "Private rules", text: "Private ticket text" };
  expect(await codexProvider.ask?.(codexProvider.find(env) ?? "", question, 10_000, new AbortController().signal)).toBe(
    "answer",
  );
  const [launch] = fake.launches();
  if (!launch) expect.unreachable();
  if (launch.args[launch.args.indexOf("--model") + 1] !== "gpt-6-luna") expect.unreachable();
  for (const arg of ["--ephemeral", "--ignore-user-config", "--ignore-rules", "shell_tool", 'web_search="disabled"'])
    if (!launch.args.includes(arg)) expect.unreachable(arg);
  if (launch.args[launch.args.indexOf("code_mode_host") - 1] !== "--disable") expect.unreachable();
  if (launch.args.some((arg) => /mcp_servers|Private/.test(arg))) expect.unreachable();
  if (launch.env.FACTORY_RUN_TOKEN !== undefined) expect.unreachable();
  const given = fake.given();
  expect(given.input).toBe(question.text);
  if (!given.instructions.includes(question.rules)) expect.unreachable();
  expect(JSON.parse(given.catalogue).models).toStrictEqual([
    {
      ...entry("gpt-6-luna", 4),
      apply_patch_tool_type: null,
      experimental_supported_tools: [],
      input_modalities: ["text"],
      default_service_tier: null,
    },
  ]);
  expect(existsSync(launch.cwd)).toBe(false);
});
