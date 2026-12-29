import { expect, onTestFinished, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAccountEmails } from "../src/activities/host/index.ts";

// Why: an address protects only if the scan gets it exactly, and a line that gives none must not cost the others.
test("the usable addresses count, and everything else is left out", async () => {
  const root = mkdtempSync(join(tmpdir(), "accounts-"));
  onTestFinished(() => rmSync(root, { recursive: true }));
  const file = join(root, "account");
  const read = (text: string) => {
    writeFileSync(file, text);
    return readAccountEmails(file);
  };
  expect(await readAccountEmails(file)).toStrictEqual([]);
  await expect(readAccountEmails(root)).rejects.toThrow();
  // The two forms of a file that was written when an address was still required.
  expect(await read("one@example.com\n")).toStrictEqual(["one@example.com"]);
  expect(await read("claude: one@example.com\r\ncodex: two@example.com\n")).toStrictEqual([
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
    "newcomer: five@example.com",
    "New comer: seven@example.com",
    "",
    "agy: six@example.com\n",
  ];
  expect(await read(mixed.join("\n"))).toStrictEqual([
    "one@example.com",
    "two@example.com",
    "five@example.com",
    "six@example.com",
  ]);
  expect(await read(`claude: one@example.com\n${"x".repeat(4096)}`)).toStrictEqual(["one@example.com"]);
});
