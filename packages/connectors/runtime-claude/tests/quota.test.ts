// What is left of the plan, asked from a stand-in. The real program is never started here.

import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ClaudeHost, claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { validateQuotaObservation } from "@acharapakha/factory-contracts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

async function read(printed: string) {
  const root = mkdtempSync(join(tmpdir(), "claude-quota-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const program = join(root, "claude");
  writeFileSync(program, "stand-in", { mode: 0o700 });
  const commands: string[][] = [];
  const host: ClaudeHost = {
    launch: async () => expect.unreachable("no session starts"),
    runBounded: async () => expect.unreachable("no bounded command"),
    runBriefly: async ({ args }) => {
      if (args[0] === "--version") return "2.1.358 (Claude Code)\n";
      commands.push([...args]);
      return printed;
    },
  };
  const runtime = claudeRuntime(
    {
      program,
      profile: { model: "claude-opus-5-6", effort: "medium" },
      tools: ["mcp__factory__ping"],
      runToken: () => expect.unreachable("no session starts"),
    },
    host,
  );
  const reading = await runtime.pollQuota("host-login");
  expect(validateQuotaObservation(reading)).toBeTruthy();
  expect(commands[0]?.join(" ")).toMatch(/^--print \/usage /);
  return reading;
}
const answer = (result: string, more = {}) => JSON.stringify({ type: "result", is_error: false, result, ...more });
const WEEK = "Current week (all models): 64% used · day 6 of 7 · resets Dec 30 at 3pm (Europe/Warsaw)";

describe("quota", () => {
  // Why: a used-up window of one model would block every other model of the account.
  it("the windows of all models are read, and one model's own window is not", async () => {
    const reading = await read(answer(`Current session: 100% used\n${WEEK}\nCurrent week (Fable): 100% used`));
    expect(reading).toMatchObject({
      provider: "claude",
      providerAccountRef: "host-login",
      variant: "observed",
      windows: [
        { kind: "five_hour", unit: "percent", remaining: 0, limitReached: true },
        { kind: "seven_day", unit: "percent", remaining: 36, limitReached: false },
      ],
    });
    expect(reading.variant === "observed" && reading.windows.length).toBe(2);
  });

  // Why: without the reset the factory can't tell a rest that must last for days from one that is soon full again.
  it("the reset is read in its time zone, also over the new year, and an impossible one is left out", async () => {
    setSystemTime(new Date("2026-12-31T05:00:00.000Z"));
    const resets = async (session: string, week: string) => {
      const said = `Current session: 40% used · ${session}\nCurrent week (all models): 18% used · day 2 of 7 · ${week}`;
      const reading = await read(answer(said));
      if (reading.variant !== "observed") expect.unreachable();
      expect(reading.windows.map(({ remaining }) => remaining)).toStrictEqual([60, 82]);
      return reading.windows.map(({ resetsAt }) => resetsAt);
    };
    expect(await resets("resets 9:30am (Europe/Warsaw)", "resets Jan 5 at 3pm (Europe/Warsaw)")).toStrictEqual([
      "2026-12-31T08:30:00.000Z",
      "2027-01-05T14:00:00.000Z",
    ]);
    expect(await resets("resets 12am (America/Los_Angeles)", "resets Jan 5, 2027, 12:59pm (UTC)")).toStrictEqual([
      "2026-12-31T08:00:00.000Z",
      "2027-01-05T12:59:00.000Z",
    ]);
    expect(await resets("resets 4am (UTC)", "resets Jan 20 at 3pm (UTC)")).toStrictEqual([undefined, undefined]);
    // Why: an impossible time must not become a real one, or a used-up account waits for it.
    for (const wrong of ["13pm", "0am", "9:75am"])
      expect(await resets(`resets ${wrong} (UTC)`, "resets Foo 31 at 3pm (UTC)")).toStrictEqual([undefined, undefined]);
    expect(await resets("resets soon", "resets Jan 5 at 3pm (Nowhere/Land)")).toStrictEqual([undefined, undefined]);
  });

  for (const [name, printed] of [
    ["no answer", ""],
    ["other words", answer("Your plan is fine.")],
    ["a refusal", answer(WEEK, { is_error: true })],
    ["an impossible share", answer(WEEK.replace("64", "640"))],
  ] as const)
    it(`${name} gives no reading and stops nothing`, async () => {
      expect((await read(printed)).variant).toBe("unavailable");
    });
});

afterEach(async () => {
  setSystemTime();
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
