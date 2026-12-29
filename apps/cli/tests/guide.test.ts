import { describe, expect, it } from "bun:test";
import { cli } from "./cli-fixture.ts";

const guide = async (...args: string[]) => (await cli({}, ["guide", ...args])).stdout;

const SECTION = `## A ticket that the factory can build
- Describe one change: what is wrong today, and what is true afterwards.
- Give the exact texts and numbers. The agent can't ask anybody while it works.
- Write each result as a checkbox: - [ ] <what is true>.

## Rules
`;

const RULE =
  "- When the user wants a ticket written: one change per ticket. Say what is wrong today and what is true afterwards, with the exact texts and numbers.";

describe("guide", () => {
  // Why: the writer needs the expected behavior and exact texts and numbers.
  it("the guide says how to write a ticket, in a section and in its last rule", async () => {
    const text = await guide();
    expect(text.includes(`\n\n${SECTION}`), text).toBeTruthy();
    const [, rules] = text.split("\n## Rules\n");
    expect(rules?.split("\n\n")[0]?.split("\n").at(-1)).toBe(RULE);
    expect(JSON.parse(await guide("--json")).guide).toBe(text.trimEnd());
  });
});
