// Whose login the installed program uses, asked from a stand-in. The real program is never started here.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { readClaudeAccount } from "@acharapakha/factory-connectors/runtime-claude";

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

test("a signed-out program is signed out, also when it ends with an error code", async () => {
  assert.deepEqual(await readClaudeAccount(program('{"loggedIn":false,"authMethod":"none"}', "exit 1")), {
    state: "signed_out",
  });
});

// Why: "signed out" would ask a person to sign in again, and an error that quotes the answer would leak the address.
for (const [name, text] of [
  ["no address", JSON.stringify({ ...SIGNED_IN, email: undefined })],
  ["an address in another form", JSON.stringify({ ...SIGNED_IN, email: `Someone <${ADDRESS}>` })],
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
  const path = program(JSON.stringify(SIGNED_IN), "exec sleep 60");
  assert.deepEqual(await readClaudeAccount(path, 500), { state: "unreadable", reason: "timeout" });
});

test("a program that isn't there is unreadable", async () => {
  assert.deepEqual(await readClaudeAccount(join(root, "none")), { state: "unreadable", reason: "launch_failed" });
});
