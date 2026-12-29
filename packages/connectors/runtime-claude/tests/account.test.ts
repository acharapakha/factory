// Whether the installed program is signed in, asked from a stand-in. The real program is never started here.

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askClaude, readClaudeAccount } from "@acharapakha/factory-connectors/runtime-claude";
import { alive } from "./fake.ts";

const ADDRESS = "someone@example.com";
const SIGNED_IN = { loggedIn: true, authMethod: "claude.ai", email: ADDRESS, subscriptionType: "max" };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "claude-account-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A program that notes its arguments, prints `text` and then runs `end`. */
function program(text: string, end = "exit 0"): string {
  const path = join(root, "claude");
  writeFileSync(join(root, "answer"), text);
  writeFileSync(path, `#!/bin/sh\necho "$@" >> '${root}/asked'\ncat '${root}/answer'\n${end}\n`, { mode: 0o700 });
  return path;
}

test("a signed-in program gives the two kinds and no other field, its address least of all", async () => {
  const path = program(JSON.stringify({ ...SIGNED_IN, orgName: "Example" }, null, 2));
  expect(await readClaudeAccount(path)).toStrictEqual({
    state: "signed_in",
    loginKind: "claude.ai",
    subscriptionKind: "max",
  });
  expect(readFileSync(join(root, "asked"), "utf8")).toBe("auth status\n");
});

test("a kind that is missing or isn't a short name is left out", async () => {
  const path = program(JSON.stringify({ loggedIn: true, email: ADDRESS, authMethod: `key of ${ADDRESS}` }));
  expect(await readClaudeAccount(path)).toStrictEqual({ state: "signed_in" });
});

test("a login without an address is signed in", async () => {
  const path = program(JSON.stringify({ ...SIGNED_IN, email: undefined }));
  expect(await readClaudeAccount(path)).toStrictEqual({
    state: "signed_in",
    loginKind: "claude.ai",
    subscriptionKind: "max",
  });
});

test("a signed-out program is signed out, also when it ends with an error code", async () => {
  expect(await readClaudeAccount(program('{"loggedIn":false,"authMethod":"none"}', "exit 1"))).toStrictEqual({
    state: "signed_out",
  });
});

// Why: "signed out" would ask a person to sign in again, and an error that quotes the answer would leak the address.
for (const [name, text] of [
  ["no sign-in state", JSON.stringify({ ...SIGNED_IN, loggedIn: "true" })],
  ["text that isn't JSON", `Signed in as ${ADDRESS}`],
  ["JSON of another form", JSON.stringify([SIGNED_IN])],
  ["no answer", ""],
] as const)
  test(`${name} is unreadable`, async () => {
    expect(await readClaudeAccount(program(text))).toStrictEqual({ state: "unreadable", reason: "answer_invalid" });
  });

test("too much output is unreadable", async () => {
  const path = program(JSON.stringify({ ...SIGNED_IN, more: "x".repeat(64 * 1024) }));
  expect(await readClaudeAccount(path)).toStrictEqual({ state: "unreadable", reason: "output_limit" });
});

test("a program that hangs after its answer is ended and unreadable", async () => {
  const path = program(JSON.stringify(SIGNED_IN), `echo $$ > '${root}/pid'\nexec sleep 60`);
  expect(await readClaudeAccount(path, 3_000)).toStrictEqual({ state: "unreadable", reason: "timeout" });
  expect(alive(Number(readFileSync(join(root, "pid"), "utf8")))).toBe(false);
});

test("a program that isn't there or whose interpreter is missing can't be started", async () => {
  const failed = { state: "unreadable", reason: "launch_failed" };
  expect<unknown>(await readClaudeAccount(join(root, "none"))).toStrictEqual(failed);
  const path = join(root, "broken");
  writeFileSync(path, `#!${root}/none\n`, { mode: 0o700 });
  expect<unknown>(await readClaudeAccount(path)).toStrictEqual(failed);
});

// Why: the text holds a stranger's ticket and code, so the model must have nothing to act with.
test("a question goes to the program without tools or settings, and only a good end gives an answer", async () => {
  const ask = (path: string, ms = 10_000) =>
    askClaude(path, { rules: "Say yes or no.", text: "A question" }, ms, new AbortController().signal);
  expect(await ask(program("no"))).toBe("no");
  const asked = readFileSync(join(root, "asked"), "utf8");
  for (const part of ["--print", "--tools  --strict-mcp-config --setting-sources  --", "--no-session-persistence"])
    if (!asked.includes(part)) expect.unreachable(part);
  expect(await ask(program("no", "exit 1"))).toBe(undefined);
  expect(await ask(program("no", "sleep 30"), 500)).toBe(undefined);
});
