// What is left of the plan, asked from a stand-in. The real program is never started here.

import { expect, onTestFinished, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { validateQuotaObservation } from "@acharapakha/factory-contracts";

async function read(printed: string) {
  const root = mkdtempSync(join(tmpdir(), "claude-quota-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const program = join(root, "claude");
  writeFileSync(join(root, "answer"), printed);
  const version = 'if [ "$1" = "--version" ]; then echo "2.1.358 (Claude Code)"; exit; fi';
  writeFileSync(program, `#!/bin/sh\n${version}\necho "$@" > '${root}/asked'\ncat '${root}/answer'\n`, { mode: 0o700 });
  const runtime = claudeRuntime({
    program,
    profile: { model: "claude-opus-5-6", effort: "medium" },
    tools: ["mcp__factory__ping"],
    runToken: () => expect.unreachable("no session starts"),
  });
  const reading = await runtime.pollQuota("host-login");
  expect(validateQuotaObservation(reading)).toBeTruthy();
  expect(readFileSync(join(root, "asked"), "utf8")).toMatch(/^--print \/usage /);
  return reading;
}
const answer = (result: string, more = {}) => JSON.stringify({ type: "result", is_error: false, result, ...more });
const WEEK = "Current week (all models): 64% used · day 6 of 7 · resets Dec 30 at 3pm (Europe/Warsaw)";

// Why: a used-up window of one model would block every other model of the account.
test("the windows of all models are read, and one model's own window is not", async () => {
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

for (const [name, printed] of [
  ["no answer", ""],
  ["other words", answer("Your plan is fine.")],
  ["a refusal", answer(WEEK, { is_error: true })],
  ["an impossible share", answer(WEEK.replace("64", "640"))],
] as const)
  test(`${name} gives no reading and stops nothing`, async () => {
    expect((await read(printed)).variant).toBe("unavailable");
  });
