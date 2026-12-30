import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

function installed(fake: ReturnType<typeof install>) {
  fake.set({
    scenario: "question",
    models: LIST,
    usage: USAGE,
    lines: [JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "answer", usage: {} } })],
  });
  const signOut = () => fake.set({ models: undefined, usage: undefined });
  return {
    connector: fake.connector,
    env: { PATH: fake.root },
    fake,
    signOut,
    failQuestion: () => fake.set({ exit: 1 }),
  };
}

describe("models", () => {
  let fixture: ReturnType<typeof install>;
  beforeEach(() => {
    fixture = install();
  });
  afterEach(() => fixture.dispose());

  providerConformance("agy", () => installed(fixture));
  it("resumes a closed question and reports only this turn's usage", async () => {
    const { connector, env, fake } = installed(fixture);
    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: "00000000-0000-4000-8000-000000000001" }),
        JSON.stringify({
          event: "result",
          result: { status: "SUCCESS", response: "answer", usage: { output_tokens: 3 } },
        }),
      ],
    });
    const signal = new AbortController().signal;
    const path = connector.find(env) ?? "";
    const model = (await connector.models(path, signal)).find((m) => m.tier === "fast");
    if (!model || !connector.chat) expect.unreachable();
    const question = { rules: "Private rules", text: "A question", model: model.model };
    const first = await connector.chat(path, question, 10000, signal);
    if (!first?.continuation) expect.unreachable();
    const next = await connector.chat(path, { ...question, continuation: first.continuation }, 10000, signal);
    expect(next?.text).toBe("answer");
    expect(next?.usage.outputTokens).toBe(3);
    expect(fake.launches().at(-1)?.args).toContain("--conversation");
    expect(fake.question().servers).toEqual({});
  });

  // Why: the same maker's model could otherwise review its own work under another provider's name.
  it("only the program's Gemini models are named, each at the effort in its name", async () => {
    const { env, fake } = installed(fixture);
    const models = await fake.connector.models(fake.connector.find(env) ?? "", new AbortController().signal);
    expect(models.map(({ model, effort, tier }) => [model, effort, tier])).toStrictEqual([
      ["gemini-4-neon-high", "high", "deep"],
      ["gemini-4-carbon-medium", "medium", "strong"],
      ["gemini-4-hydrogen-low", "low", "fast"],
    ]);
  });

  // Why: an old program can delete the login of the whole machine.
  it("a program that is too old is never asked with the user's login", async () => {
    const fake = fixture;
    fake.set({ models: LIST, version: "1.6.0" });
    await expect(fake.connector.models(fake.launcher, new AbortController().signal)).rejects.toMatchObject({
      reason: "program_too_old",
    });
    await expect(fake.connector.quota(fake.launcher, new AbortController().signal)).rejects.toMatchObject({
      reason: "program_too_old",
    });
    if (!fake.launches().every(({ env }) => env.HOME !== fake.home)) expect.unreachable();
  });

  // Why: the question contains ticket text and runs with no tools or run identity.
  it("a question sends text on stdin with the installed login and removes its conversation data", async () => {
    const { fake } = installed(fixture);
    const question = { rules: "Private rules", text: "Private ticket text" };
    expect(await fake.connector.ask?.(fake.launcher, question, 10_000, new AbortController().signal)).toBe("answer");
    const launches = fake.launches();
    const launch = launches.at(-1);
    if (!launch) expect.unreachable();
    if (!launch.args.includes("--agent")) expect.unreachable();
    if (launch.args[launch.args.indexOf("--model") + 1] !== "gemini-4-hydrogen-low") expect.unreachable();
    if (launch.args.some((arg) => arg.includes("Private"))) expect.unreachable();
    const settings = JSON.parse(launch.args[launch.args.indexOf("--settings") + 1] ?? "");
    expect(settings.permissions.allow).toStrictEqual([]);
    if (!settings.permissions.deny.includes("command(*)")) expect.unreachable();
    if (!launch.args.includes("--no-server")) expect.unreachable();
    if (launch.env.FACTORY_RUN_TOKEN !== undefined) expect.unreachable();
    expect(launch.env.HOME).toBe(fake.home);
    const data = launch.args[launch.args.indexOf("--gemini-dir") + 1];
    expect(data).toBe(join(dirname(launch.cwd), "gemini"));
    expect(existsSync(dirname(launch.cwd))).toBe(false);
    expect(existsSync(join(fake.home, ".gemini", "antigravity-cli", "history.jsonl"))).toBe(false);
    expect(fake.question()).toStrictEqual({ input: question.text, rules: question.rules, servers: {} });
    for (const command of ["mcp", "plugin"])
      if (!launches.slice(0, -1).some(({ args, env }) => args[0] === command && env.HOME === fake.home))
        expect.unreachable();
  });

  // Why: even a closed agent could start the user's hooks.
  it("a question is refused before a model turn when user hooks are present", async () => {
    const { fake } = installed(fixture);
    if (!fake.connector.ask) expect.unreachable();
    const config = join(fake.home, ".gemini", "config");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "hooks.json"), "{}");
    expect(
      await fake.connector.ask(fake.launcher, { rules: "", text: "Question" }, 10_000, new AbortController().signal),
    ).toBe(undefined);
    if (fake.launches().some(({ args }) => args.includes("--agent"))) expect.unreachable();
  });
});
