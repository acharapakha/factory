import "@acharapakha/factory-testkit-processes";
import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";

import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { install, MODEL } from "./fake.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const entry = (slug: string, priority: number, more = {}) => ({
  ...MODEL,
  slug,
  priority,
  visibility: "list",
  description: `About ${slug}`,
  supported_reasoning_levels: ["low", "medium", "high", "unsupported"].map((effort) => ({ effort })),
  ...more,
});

function installed() {
  const fake = install();
  registerTestCleanup(() => fake.dispose());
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
    connector: fake.connector,
    env: { PATH: join(fake.root, "bin") },
    fake,
    failQuestion: () => fake.set({ scenario: "failed_exit" }),
    signOut: () => fake.set({ account: null, frame: undefined }),
  };
}

describe("models", () => {
  providerConformance("codex", installed);
  it("resumes a closed question and reports only this turn's usage", async () => {
    const { connector, env, fake } = installed();
    const signal = new AbortController().signal;
    const path = connector.find(env) ?? "";
    const model = (await connector.models(path, signal)).find((m) => m.tier === "fast");
    if (!model || !connector.chat) expect.unreachable();
    const question = { rules: "Private rules", text: "A question", model: model.model };
    const first = await connector.chat(path, question, 10000, signal);
    if (!first?.continuation) expect.unreachable();
    const next = await connector.chat(path, { ...question, continuation: first.continuation }, 10000, signal);
    // Without a model it takes the one of a short question, and keeps the conversation all the same.
    const { model: _, ...short } = question;
    const unnamed = await connector.chat(path, short, 10000, signal);
    if (!unnamed?.continuation) expect.unreachable();
    const more = { ...short, continuation: unnamed.continuation };
    expect((await connector.chat(path, more, 10000, signal))?.text).toBe("answer");
    expect(next?.text).toBe("answer");
    expect(next?.usage.outputTokens).toBe(3);
    expect(fake.launches().at(-1)?.args).toContain("resume");
    expect(fake.launches().at(-1)?.args).toContain("code_mode_host");
  });

  it("each family gives its first model that the program shows", async () => {
    const { connector, env } = installed();
    const models = await connector.models(connector.find(env) ?? "", new AbortController().signal);
    expect(models.map(({ model, tier }) => [model, tier])).toStrictEqual([
      ["gpt-6-astra", "deep"],
      ["gpt-6-sol", "strong"],
      ["gpt-6-luna", "fast"],
    ]);
  });

  it("reports bundled models and their supported efforts before a login is available", async () => {
    const { connector, env, signOut } = installed();
    signOut();
    const seen: unknown[] = [];
    await expect(
      connector.models(connector.find(env) ?? "", new AbortController().signal, (models) => seen.push(...models)),
    ).rejects.toMatchObject({ reason: "login_missing" });
    expect(seen).toContainEqual(
      expect.objectContaining({
        model: "gpt-6-sol",
        effort: "medium",
        efforts: ["low", "medium", "high"],
      }),
    );
  });

  // Why: a key bills each token beyond the plan.
  it("a login with an API key joins no pool", async () => {
    const { connector, env, fake } = installed();
    fake.set({ account: { type: "apiKey" } });
    await expect(connector.models(connector.find(env) ?? "", new AbortController().signal)).rejects.toMatchObject({
      reason: "login_missing",
    });
  });

  // Why: discovery starts a program that the owner never named, so nobody else may be able to change it.
  it("a program that others can write to is never started", async () => {
    const { connector, env, fake } = installed();
    const program = connector.find(env) ?? "";
    chmodSync(program, 0o777);
    await expect(connector.models(program, new AbortController().signal)).rejects.toMatchObject({
      reason: "program_path_invalid",
    });
    if (fake.allLaunches().length !== 0) expect.unreachable();
  });

  // Why: the question contains ticket text and runs with no tools or run identity.
  it("a question uses an ephemeral closed catalogue and sends text on stdin", async () => {
    const { connector, env, fake } = installed();
    const question = { rules: "Private rules", text: "Private ticket text" };
    expect(await connector.ask?.(connector.find(env) ?? "", question, 10_000, new AbortController().signal)).toBe(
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
        tool_mode: "none",
        apply_patch_tool_type: null,
        experimental_supported_tools: [],
        input_modalities: ["text"],
        default_service_tier: null,
      },
    ]);
    expect(existsSync(launch.cwd)).toBe(false);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
