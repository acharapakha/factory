import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

const guide = async (...args: string[]) =>
  (await promisify(execFile)(process.execPath, [MAIN, "guide", ...args], { env: {}, timeout: 10_000 })).stdout;

const SECTION = `## A ticket that the factory can build
- Describe one change: what is wrong today, and what is true afterwards.
- Name the files, four at most, and a place in the code to copy from.
- Give the exact texts and numbers. The agent can't ask anybody while it works.
- Ask for a test that fails before the change. The agent has no Docker and no database, and it reaches only the hosts that the project allows.
- Write each result as a checkbox: - [ ] <what is true>. Put each command that must pass in backticks, starting with pnpm or node --test. The factory runs these itself on the finished commit.
- Name every command that the repository's CI can refuse, such as lint and type checks. The lint comes last.
- Give two tickets that change the same file an order: let one block the other in the tracker.

## Rules
`;

const RULE =
  "- When the user wants a ticket written: one change per ticket, with the files, the exact texts and numbers, and a checkbox for each result. Put each test command in backticks into a checkbox.";

// Why: a ticket without exact files, texts and commands comes back or fails.
test("the guide says how to write a ticket, in a section and in its last rule", async () => {
  const text = await guide();
  assert.ok(text.includes(`\n\n${SECTION}`), text);
  const [, rules] = text.split("\n## Rules\n");
  assert.equal(rules?.split("\n\n")[0]?.split("\n").at(-1), RULE);
  assert.equal(JSON.parse(await guide("--json")).guide, text.trimEnd());
});
