// Whose login the installed program uses, asked from a stand-in. The real program is never started here.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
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

test("a signed-in program gives its address and the two kinds, and no other field", async () => {
  const path = program(JSON.stringify({ ...SIGNED_IN, orgName: "Example" }, null, 2));
  assert.deepEqual(await readClaudeAccount(path), {
    state: "signed_in",
    address: ADDRESS,
    loginKind: "claude.ai",
    subscriptionKind: "max",
  });
  assert.equal(readFileSync(join(root, "asked"), "utf8"), "auth status\n");
});

test("a kind that is missing or isn't a short name is left out", async () => {
  const path = program(JSON.stringify({ loggedIn: true, email: ADDRESS, authMethod: `key of ${ADDRESS}` }));
  assert.deepEqual(await readClaudeAccount(path), { state: "signed_in", address: ADDRESS });
});

test("an address of the greatest lengths is accepted", async () => {
  const address = `${"a".repeat(64)}@${"b".repeat(63)}.com`;
  const path = program(JSON.stringify({ loggedIn: true, email: address }));
  assert.deepEqual(await readClaudeAccount(path), { state: "signed_in", address });
});

test("a signed-out program is signed out, also when it ends with an error code", async () => {
  assert.deepEqual(await readClaudeAccount(program('{"loggedIn":false,"authMethod":"none"}', "exit 1")), {
    state: "signed_out",
  });
});

// Why: "signed out" would ask a person to sign in again, and an error that quotes the answer would leak the address.
for (const [name, text] of [
  ["no address", JSON.stringify({ ...SIGNED_IN, email: undefined })],
  ["a name with an address", JSON.stringify({ ...SIGNED_IN, email: `Someone <${ADDRESS}>` })],
  ["an open bracket before the address", JSON.stringify({ ...SIGNED_IN, email: `<${ADDRESS}` })],
  ["an address with an empty part", JSON.stringify({ ...SIGNED_IN, email: "first..last@example.com" })],
  ["an address without a host name", JSON.stringify({ ...SIGNED_IN, email: "someone@-." })],
  ["a name before the @ that is too long", JSON.stringify({ ...SIGNED_IN, email: `${"a".repeat(65)}@example.com` })],
  ["a part of the host name that is too long", JSON.stringify({ ...SIGNED_IN, email: `a@${"b".repeat(64)}.com` })],
  ["no sign-in state", JSON.stringify({ ...SIGNED_IN, loggedIn: "true" })],
  ["text that isn't JSON", `Signed in as ${ADDRESS}`],
  ["JSON of another form", JSON.stringify([SIGNED_IN])],
  ["no answer", ""],
] as const)
  test(`${name} is unreadable`, async () => {
    assert.deepEqual(await readClaudeAccount(program(text)), { state: "unreadable", reason: "answer_invalid" });
  });

test("too much output is unreadable", async () => {
  const path = program(JSON.stringify({ ...SIGNED_IN, more: "x".repeat(64 * 1024) }));
  assert.deepEqual(await readClaudeAccount(path), { state: "unreadable", reason: "output_limit" });
});

test("a program that hangs after its answer is ended and unreadable", async () => {
  const path = program(JSON.stringify(SIGNED_IN), `echo $$ > '${root}/pid'\nexec sleep 60`);
  assert.deepEqual(await readClaudeAccount(path, 3_000), { state: "unreadable", reason: "timeout" });
  assert.equal(alive(Number(readFileSync(join(root, "pid"), "utf8"))), false);
});

test("a program that isn't there or whose interpreter is missing can't be started", async () => {
  const failed = { state: "unreadable", reason: "launch_failed" };
  assert.deepEqual(await readClaudeAccount(join(root, "none")), failed);
  const path = join(root, "broken");
  writeFileSync(path, `#!${root}/none\n`, { mode: 0o700 });
  assert.deepEqual(await readClaudeAccount(path), failed);
});

// Why: the text holds a stranger's ticket and code, so the model must have nothing to act with.
test("a question goes to the program without tools or settings, and only a good end gives an answer", async () => {
  const ask = (path: string, ms = 10_000) =>
    askClaude(path, { rules: "Say yes or no.", text: "A question" }, ms, new AbortController().signal);
  assert.equal(await ask(program("no")), "no");
  const asked = readFileSync(join(root, "asked"), "utf8");
  for (const part of ["--print", "--tools  --strict-mcp-config --setting-sources  --", "--no-session-persistence"])
    assert.ok(asked.includes(part), part);
  assert.equal(await ask(program("no", "exit 1")), undefined);
  assert.equal(await ask(program("no", "sleep 30"), 500), undefined);
});
