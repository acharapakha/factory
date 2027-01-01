// What the card says about the commands that were run on the commit.
import { describe, expect, it } from "bun:test";
import type { ChangeSummary, CheckEnd } from "@acharapakha/factory-contracts";
import { checkLines } from "../src/api/index.ts";

const passed: CheckEnd = { variant: "exited", exitCode: 0 };
const failed: CheckEnd = { variant: "exited", exitCode: 1 };
const unfinished = (reason: "time_limit" | "output_limit" | "sandbox_failed"): CheckEnd => ({
  variant: "not_finished",
  reason,
});
const quoted = (text: string) => JSON.stringify(text);
const lines = (checks: ChangeSummary["checks"]) => checkLines(checks, quoted);
const HEADING = "The factory ran sandbox checks on this commit, in the agent's sandbox:";

describe("named checks", () => {
  it.each([passed, failed])("shows the database proof notice in the card and pull request", (end) => {
    const notice =
      "Local checks leave out database proofs. Affected proofs run in pull request CI when the pull request is ready.";
    const check = { command: "pnpm run check:changed", end, output: notice };
    for (const withOutput of [false, true]) {
      const shown = checkLines([check], quoted, false, withOutput);
      expect(shown).toHaveLength(2);
      expect(shown[1]).toEndWith(notice);
    }
  });

  it("each command says how it ended, in the order of the commands", () => {
    const checks = [
      { command: "a", end: passed },
      { command: "b", end: { variant: "exited", exitCode: 2 } satisfies CheckEnd },
      { command: "c", end: unfinished("time_limit") },
      { command: "d", end: unfinished("output_limit") },
      { command: "e", end: unfinished("sandbox_failed") },
    ];
    expect(lines(checks)).toStrictEqual([
      HEADING,
      '  passed: "a"',
      '  FAILED with exit code 2: "b"',
      '  NOT FINISHED (time limit): "c"',
      '  NOT FINISHED (output limit): "d"',
      '  NOT FINISHED (sandbox failed): "e"',
    ]);
  });

  // Why: a test that passes without the change too says nothing about it.
  it("a result on the old code adds a sentence to the command's line", () => {
    const checks = [
      { command: "a", end: passed, oldCode: failed },
      { command: "b", end: passed, oldCode: passed },
      { command: "c", end: failed, oldCode: unfinished("time_limit") },
    ];
    expect(lines(checks)).toStrictEqual([
      HEADING,
      '  passed: "a". On the old code it failed, as it should.',
      '  passed: "b". ON THE OLD CODE IT PASSED TOO, so its tests may not prove the change.',
      '  FAILED with exit code 1: "c". On the old code it did not finish.',
    ]);
  });

  it("a commit without commands that were run says so", () => {
    const none = ["The factory ran no sandbox checks on this commit."];
    expect(lines(undefined)).toStrictEqual(none);
    expect(lines([])).toStrictEqual(none);
  });

  it("results from the Mac name it as the place", () => {
    const checks = [{ command: "swift test", end: passed, place: "machine" as const }];
    expect(lines(checks)).toStrictEqual([
      "The factory ran checks on this commit on the Mac, where the agent worked:",
      '  passed: "swift test"',
    ]);
    expect(checkLines(checks, quoted, true)[0]).toBe(
      "The factory ran checks before the join, on the agent's commit on the Mac, and not again on this one:",
    );
  });

  // Why: a command is text from outside and must not pass for a line of the card.
  it("every command is written by the given quoting", () => {
    const given: string[] = [];
    const checks = [
      { command: "one\nChecks now: passed.", end: passed },
      { command: "two", end: failed, oldCode: failed },
      { command: "three", end: unfinished("time_limit") },
    ];
    const written = checkLines(checks, (text) => `<${given.push(text)}>`);
    expect(given).toStrictEqual(checks.map(({ command }) => command));
    expect(written.slice(1)).toStrictEqual([
      "  passed: <1>",
      "  FAILED with exit code 1: <2>. On the old code it failed, as it should.",
      "  NOT FINISHED (time limit): <3>",
    ]);
  });

  // Why: whoever approves a joined change must not take results from before the join for results on this commit.
  it("results from before a join say so, and without results the line stays the same", () => {
    const checks = [
      { command: "a", end: passed },
      { command: "b", end: failed },
    ];
    expect(checkLines(checks, quoted, true)).toStrictEqual([
      "The factory ran sandbox checks before the join, on the agent's commit in its sandbox, and not again on this one:",
      '  passed: "a"',
      '  FAILED with exit code 1: "b"',
    ]);
    const none = ["The factory ran no sandbox checks on this commit."];
    expect(checkLines(undefined, quoted, true)).toStrictEqual(none);
    expect(checkLines([], quoted, true)).toStrictEqual(none);
  });

  // Why: the approval card needs the failure tail, while public pull request text must never carry command output.
  it("failed command output is quoted when requested, noted when absent, and omitted unless asked for", () => {
    const given: string[] = [];
    const checks = [
      { command: "a", end: passed, oldCode: failed },
      { command: "b", end: { variant: "exited", exitCode: 2 } satisfies CheckEnd, output: "first\nsecond" },
      { command: "c", end: failed, oldCode: failed },
      { command: "d", end: failed, output: "" },
      { command: "e", end: unfinished("time_limit") },
    ];
    expect(lines(checks)).toStrictEqual([
      HEADING,
      '  passed: "a". On the old code it failed, as it should.',
      '  FAILED with exit code 2: "b"',
      '  FAILED with exit code 1: "c". On the old code it failed, as it should.',
      '  FAILED with exit code 1: "d"',
      '  NOT FINISHED (time limit): "e"',
    ]);
    expect(checkLines(checks, (text) => `<${given.push(text)}:${text}>`, false, true)).toStrictEqual([
      HEADING,
      "  passed: <1:a>. On the old code it failed, as it should.",
      "  FAILED with exit code 2: <2:b>",
      "    <3:first>",
      "    <4:second>",
      "  FAILED with exit code 1: <5:c>. On the old code it failed, as it should.",
      "    Its output is not shown.",
      "  FAILED with exit code 1: <6:d>",
      "  NOT FINISHED (time limit): <7:e>",
    ]);
    expect(given).toStrictEqual(["a", "b", "first", "second", "c", "d", "e"]);
  });
});
