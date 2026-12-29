// The models of the installed program, asked from a stand-in. The real program is never started here.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { claudeProvider } from "@acharapakha/factory-connectors/runtime-claude";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";

function install(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "claude-models-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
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
test("a model is named by the version that the program tells, and marked when the plan doesn't cover it", async (t) => {
  const { env, model } = install(t);
  const names = async () =>
    (await claudeProvider.models(claudeProvider.find(env) ?? "", t.signal)).map((entry) => [
      entry.model,
      entry.beyondPlan,
    ]);
  const others = [
    ["claude-opus-5-6", false],
    ["claude-haiku-5-5", false],
  ];
  assert.deepEqual(await names(), [["claude-fable-5-2", true], ...others]);
  model("fable", "Fable 6");
  assert.deepEqual(await names(), [["claude-fable-6", false], ...others]);
});

// Why: a key bills each token beyond the plan.
test("a login without a plan joins no pool", async (t) => {
  const { env, says } = install(t);
  says("login", '{"loggedIn":true,"email":"someone@example.com"}');
  await assert.rejects(claudeProvider.models(claudeProvider.find(env) ?? "", t.signal), { reason: "login_missing" });
});
