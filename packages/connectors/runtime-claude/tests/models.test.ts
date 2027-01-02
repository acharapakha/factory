// The models of the installed program, asked from a stand-in. The real program is never started here.

import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeProvider, createClaudeProvider } from "@acharapakha/factory-connectors/runtime-claude";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function install() {
  const root = mkdtempSync(join(tmpdir(), "claude-models-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const answers = new Map<string, string>();
  const says = (name: string, text: string) => answers.set(name, text);
  const model = (family: string, name: string, more = "") =>
    says(
      `model ${family}`,
      JSON.stringify({ is_error: false, result: `Set model to \`${name}\` for this session only${more}` }),
    );
  says("login", '{"loggedIn":true,"email":"someone@example.com","subscriptionType":"max"}');
  says(
    "usage",
    JSON.stringify({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "usage",
        response: {
          subscription_type: "max",
          rate_limits_available: true,
          rate_limits: {
            five_hour: { utilization: 3, resets_at: null },
            seven_day: null,
            limits: null,
            extra_usage: null,
          },
          behaviors: null,
        },
      },
    }),
  );
  model("fable", "Fable 5.2", " · Draws from usage credits");
  model("opus", "Opus 5.6");
  model("haiku", "Haiku 5.5");
  says("answer", "answer");
  writeFileSync(join(root, "claude"), "stand-in", { mode: 0o700 });
  const launches: (readonly string[])[] = [];
  const connector = createClaudeProvider({
    launch: async () => expect.unreachable("no session starts"),
    runBriefly: async ({ args }) => answers.get(args.includes("--input-format") ? "usage" : (args[1]?.slice(1) ?? "")),
    runBounded: async ({ args }) => {
      launches.push(args);
      const stdout = answers.get(args[0] === "auth" ? "login" : "answer");
      return { code: stdout === undefined ? 1 : 0, stdout: stdout ?? "" };
    },
  });
  return {
    connector,
    launches,
    env: { PATH: root },
    model,
    says,
    failQuestion: () => answers.delete("answer"),
    signOut: () => {
      says("login", '{"loggedIn":false}');
      says("usage", "");
    },
  };
}

describe("models", () => {
  providerConformance("claude", install);
  providerConformance("claude billed by usage", () => {
    const installed = install();
    installed.says("login", '{"loggedIn":true,"email":"someone@example.com","subscriptionType":"enterprise"}');
    installed.says(
      "usage",
      JSON.stringify({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: "usage",
          response: {
            subscription_type: "enterprise",
            rate_limits_available: true,
            rate_limits: {
              five_hour: null,
              seven_day: null,
              limits: null,
              extra_usage: {
                is_enabled: true,
                monthly_limit: null,
                used_credits: 27140,
                utilization: null,
                currency: "USD",
              },
            },
            behaviors: null,
          },
        },
      }),
    );
    return installed;
  });
  it("resumes a closed question and reports only this turn's usage", async () => {
    const { connector, env, says, launches } = install();
    says("", "1.0.0 (Claude Code)\n");
    says(
      "answer",
      JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        result: "answer",
        session_id: "00000000-0000-4000-8000-000000000001",
        usage: { output_tokens: 3 },
      }),
    );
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
    expect(launches.at(-1)).toContain("--resume");
    expect(launches.at(-1)).toContain("--strict-mcp-config");
  });

  // Why: usage credits cost money beyond the plan, and nobody agreed to that.
  it("a model is named by the version that the program tells, and marked when the plan doesn't cover it", async () => {
    const { connector, env, model } = install();
    const models = await connector.models(connector.find(env) ?? "", new AbortController().signal);
    expect(models.find(({ model }) => model === "claude-opus-5-6")).toMatchObject({
      effort: "medium",
      efforts: ["low", "medium", "high", "xhigh", "max"],
    });
    const names = async () =>
      (await connector.models(connector.find(env) ?? "", new AbortController().signal)).map((entry) => [
        entry.model,
        entry.beyondPlan,
      ]);
    const others = [
      ["claude-opus-5-6", false],
      ["claude-haiku-5-5", false],
    ];
    expect(await names()).toStrictEqual([["claude-fable-5-2", true], ...others]);
    model("fable", "Fable 6");
    expect(await names()).toStrictEqual([["claude-fable-6", false], ...others]);
  });

  // Why: a key bills each token beyond the plan.
  it("a login without a plan joins no pool", async () => {
    const { connector, env, says } = install();
    says("login", '{"loggedIn":true,"email":"someone@example.com"}');
    await expect(connector.models(connector.find(env) ?? "", new AbortController().signal)).rejects.toMatchObject({
      reason: "login_missing",
    });
  });

  it("the connector publishes the checked list prices for its models", () => {
    expect(claudeProvider.prices).toStrictEqual({
      source: "https://platform.claude.com/docs/en/about-claude/pricing",
      checkedOn: "2026-12-27",
      models: [
        { provider: "claude", model: "claude-fable-5-2", rates: ["8", "10", "16", "0.20", "40"] },
        { provider: "claude", model: "claude-opus-5-6", rates: ["4", "5", "8", "0.20", "20"] },
        { provider: "claude", model: "claude-sonnet-5-6", rates: ["2", "2.50", "4", "0.10", "10"] },
        {
          provider: "claude",
          model: "claude-haiku-5-5",
          rates: ["0.10", "0.125", "0.20", "0.01", "0.50"],
          longPrompt: { aboveInputTokens: 100_000n, rates: ["0.50", "0.625", "1", "0.05", "2.50"] },
        },
      ],
    });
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
