// What is left of the plan, asked from a stand-in. The real program is never started here.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { validateQuotaObservation } from "@acharapakha/factory-contracts";

async function read(t: TestContext, printed: string) {
  const root = mkdtempSync(join(tmpdir(), "claude-quota-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const program = join(root, "claude");
  writeFileSync(join(root, "answer"), printed);
  const version = 'if [ "$1" = "--version" ]; then echo "2.1.358 (Claude Code)"; exit; fi';
  writeFileSync(program, `#!/bin/sh\n${version}\necho "$@" > '${root}/asked'\ncat '${root}/answer'\n`, { mode: 0o700 });
  const runtime = claudeRuntime({
    program,
    profile: { model: "claude-opus-5-6", effort: "medium" },
    tools: ["mcp__factory__ping"],
    runToken: () => assert.fail("no session starts"),
  });
  const reading = await runtime.pollQuota("host-login");
  assert.ok(validateQuotaObservation(reading));
  assert.match(readFileSync(join(root, "asked"), "utf8"), /^--print \/usage /);
  return reading;
}
const answer = (result: string, more = {}) => JSON.stringify({ type: "result", is_error: false, result, ...more });
const WEEK = "Current week (all models): 64% used · day 6 of 7 · resets Dec 30 at 3pm (Europe/Warsaw)";

// Why: a used-up window of one model would block every other model of the account.
test("the windows of all models are read, and one model's own window is not", async (t) => {
  const reading = await read(t, answer(`Current session: 100% used\n${WEEK}\nCurrent week (Fable): 100% used`));
  assert.partialDeepStrictEqual(reading, {
    provider: "claude",
    providerAccountRef: "host-login",
    variant: "observed",
    windows: [
      { kind: "five_hour", unit: "percent", remaining: 0, limitReached: true },
      { kind: "seven_day", unit: "percent", remaining: 36, limitReached: false },
    ],
  });
  assert.equal(reading.variant === "observed" && reading.windows.length, 2);
});

for (const [name, printed] of [
  ["no answer", ""],
  ["other words", answer("Your plan is fine.")],
  ["a refusal", answer(WEEK, { is_error: true })],
  ["an impossible share", answer(WEEK.replace("64", "640"))],
] as const)
  test(`${name} gives no reading and stops nothing`, async (t) => {
    assert.equal((await read(t, printed)).variant, "unavailable");
  });
