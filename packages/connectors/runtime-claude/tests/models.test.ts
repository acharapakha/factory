// The models of the installed program, asked from a stand-in. The real program is never started here.

import { expect, onTestFinished, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeProvider } from "@acharapakha/factory-connectors/runtime-claude";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";

function install() {
  const root = mkdtempSync(join(tmpdir(), "claude-models-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const says = (name: string, text: string) => writeFileSync(join(root, name), text);
  const model = (family: string, name: string, more = "") =>
    says(
      `model ${family}`,
      JSON.stringify({ is_error: false, result: `Set model to \`${name}\` for this session only${more}` }),
    );
  says("login", '{"loggedIn":true,"email":"someone@example.com","subscriptionType":"max"}');
  says("usage", JSON.stringify({ is_error: false, result: "Current session: 3% used" }));
  model("fable", "Fable 5.2", " · Draws from usage credits");
  model("opus", "Opus 5.6");
  model("haiku", "Haiku 5.5");
  says("answer", "answer");
  const script = `#!/bin/sh\ncd '${root}'\nif [ "$1" = auth ]; then cat login; elif [ "$2" = --model ]; then cat >/dev/null; cat answer; else cat "\${2#/}"; fi\n`;
  writeFileSync(join(root, "claude"), script, { mode: 0o700 });
  return {
    connector: claudeProvider,
    env: { PATH: root },
    model,
    says,
    failQuestion: () => rmSync(join(root, "answer")),
    signOut: () => {
      says("login", '{"loggedIn":false}');
      says("usage", "");
    },
  };
}

providerConformance("claude", install);

// Why: usage credits cost money beyond the plan, and nobody agreed to that.
test("a model is named by the version that the program tells, and marked when the plan doesn't cover it", async () => {
  const { env, model } = install();
  const names = async () =>
    (await claudeProvider.models(claudeProvider.find(env) ?? "", new AbortController().signal)).map((entry) => [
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
test("a login without a plan joins no pool", async () => {
  const { env, says } = install();
  says("login", '{"loggedIn":true,"email":"someone@example.com"}');
  await expect(
    claudeProvider.models(claudeProvider.find(env) ?? "", new AbortController().signal),
  ).rejects.toMatchObject({ reason: "login_missing" });
});

test("the connector publishes the checked list prices for its models", () => {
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
