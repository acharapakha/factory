import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { agyProvider } from "@acharapakha/factory-connectors/runtime-agy";
import { providerConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { install } from "./fake.ts";

const LIST = `Fetching available models...
gemini-4-neon-low\tNeon (Low)
gemini-4-neon-high\tNeon (High)
gemini-4-carbon-medium\tCarbon (Medium)
gemini-4-hydrogen-low\tHydrogen (Low)
claude-carbon-medium\tAnother maker's model
`;
const buckets = ["weekly", "5h"].map((window) => ({ window, remaining_fraction: 0.5 }));
const USAGE = {
  status: "SUCCESS",
  command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets }] } },
};

function installed(t: TestContext) {
  const fake = install();
  t.after(() => fake.dispose());
  fake.set({
    scenario: "question",
    models: LIST,
    usage: USAGE,
    lines: [JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "answer", usage: {} } })],
  });
  const signOut = () => fake.set({ models: undefined, usage: undefined });
  return { connector: agyProvider, env: { PATH: fake.root }, fake, signOut, failQuestion: () => fake.set({ exit: 1 }) };
}

providerConformance("agy", installed);

// Why: the same maker's model could otherwise review its own work under another provider's name.
test("only the program's Gemini models are named, each at the effort in its name", async (t) => {
  const { env } = installed(t);
  const models = await agyProvider.models(agyProvider.find(env) ?? "", t.signal);
  assert.deepEqual(
    models.map(({ model, effort, tier }) => [model, effort, tier]),
    [
      ["gemini-4-neon-high", "high", "deep"],
      ["gemini-4-carbon-medium", "medium", "strong"],
      ["gemini-4-hydrogen-low", "low", "fast"],
    ],
  );
});

// Why: an old program can delete the login of the whole machine.
test("a program that is too old is never asked with the user's login", async (t) => {
  const fake = install();
  t.after(() => fake.dispose());
  fake.set({ models: LIST, version: "1.6.0" });
  await assert.rejects(agyProvider.models(fake.launcher, t.signal), { reason: "program_too_old" });
  await assert.rejects(agyProvider.quota(fake.launcher, t.signal), { reason: "program_too_old" });
  assert.ok(fake.launches().every(({ env }) => env.HOME !== fake.home));
});

// Why: the question contains ticket text and runs with no tools or run identity.
test("a question sends text on stdin with the installed login and removes its conversation data", async (t) => {
  const { fake } = installed(t);
  const question = { rules: "Private rules", text: "Private ticket text" };
  assert.equal(await agyProvider.ask?.(fake.launcher, question, 10_000, t.signal), "answer");
  const launches = fake.launches();
  const launch = launches.at(-1);
  assert.ok(launch);
  assert.ok(launch.args.includes("--agent"));
  assert.equal(launch.args[launch.args.indexOf("--model") + 1], "gemini-4-hydrogen-low");
  assert.ok(!launch.args.some((arg) => arg.includes("Private")));
  const settings = JSON.parse(launch.args[launch.args.indexOf("--settings") + 1] ?? "");
  assert.deepEqual(settings.permissions.allow, []);
  assert.ok(settings.permissions.deny.includes("command(*)"));
  assert.ok(launch.args.includes("--no-server"));
  assert.equal(launch.env.FACTORY_RUN_TOKEN, undefined);
  assert.equal(launch.env.HOME, fake.home);
  const data = launch.args[launch.args.indexOf("--gemini-dir") + 1];
  assert.equal(data, join(dirname(launch.cwd), "gemini"));
  assert.equal(existsSync(dirname(launch.cwd)), false);
  assert.equal(existsSync(join(fake.home, ".gemini", "antigravity-cli", "history.jsonl")), false);
  assert.deepEqual(fake.question(), { input: question.text, rules: question.rules, servers: {} });
  for (const command of ["mcp", "plugin"])
    assert.ok(launches.slice(0, -1).some(({ args, env }) => args[0] === command && env.HOME === fake.home));
});

// Why: even a closed agent could start the user's hooks.
test("a question is refused before a model turn when user hooks are present", async (t) => {
  const { fake } = installed(t);
  assert.ok(agyProvider.ask);
  const config = join(fake.home, ".gemini", "config");
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "hooks.json"), "{}");
  assert.equal(await agyProvider.ask(fake.launcher, { rules: "", text: "Question" }, 10_000, t.signal), undefined);
  assert.ok(!fake.launches().some(({ args }) => args.includes("--agent")));
});
