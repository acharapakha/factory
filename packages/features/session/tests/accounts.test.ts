import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAccountEmails } from "../src/activities/host/index.ts";

// Why: an address protects only if the scan gets it exactly, and a line that gives none must not cost the others.
test("the usable addresses count, and everything else is left out", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "accounts-"));
  t.after(() => rmSync(root, { recursive: true }));
  const file = join(root, "account");
  const read = (text: string) => {
    writeFileSync(file, text);
    return readAccountEmails(file);
  };
  assert.deepEqual(await readAccountEmails(file), []);
  assert.deepEqual(await readAccountEmails(root), []);
  // The two forms of a file that was written when an address was still required.
  assert.deepEqual(await read("one@example.com\n"), ["one@example.com"]);
  assert.deepEqual(await read("claude: one@example.com\ncodex: two@example.com\n"), [
    "one@example.com",
    "two@example.com",
  ]);
  const mixed = [
    "claude: one@example.com",
    "claude: two@example.com",
    "codex: one@example.com",
    "codex: a@b.co",
    "codex:three@example.com",
    'agy: "four@example.com"',
    "other: five@example.com",
    "",
    "agy: six@example.com\n",
  ];
  assert.deepEqual(await read(mixed.join("\n")), ["one@example.com", "two@example.com", "six@example.com"]);
  const many = Array.from({ length: 40 }, (_, n) => `claude: person${n}@example.com`);
  assert.equal((await read(many.join("\n"))).length, 16);
  assert.deepEqual(await read(`claude: one@example.com\n${"x".repeat(4096)}`), []);
});
