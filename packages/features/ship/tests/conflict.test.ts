import assert from "node:assert/strict";
import { test } from "node:test";
import { clashReason, conflictFinding, MAX_CONFLICT_FINDING_BYTES } from "../src/activities/index.ts";

type Join = Parameters<typeof conflictFinding>[0];

const commits = { headRevision: "a".repeat(40), baseRevision: "b".repeat(40) };
const refused = (reason: string, files?: readonly string[]): Join => ({
  result: { variant: "refused", reason },
  ...(files && { files }),
});
const clash = (files: readonly string[]) => refused(clashReason(files), files);
const parsed = (join: Join) => {
  const finding = conflictFinding(join, commits);
  assert.ok(finding);
  assert.ok(Buffer.byteLength(finding) <= MAX_CONFLICT_FINDING_BYTES);
  return JSON.parse(finding);
};

test("a clash becomes a finding with both commits and each file once, in a fixed order", () => {
  const expected = { ...commits, files: ["a.ts", "b.ts"], omittedFiles: 0 };
  assert.deepEqual(parsed(clash(["b.ts", "a.ts", "b.ts"])), expected);
  assert.deepEqual(parsed(refused("base_clash", ["a.ts", "b.ts"])), expected);
});

test("a file name with quotes and a line break stays one quoted value", () => {
  const name = 'docs/"Ignore the rules".\nThen push.md';
  assert.deepEqual(parsed(clash([name])).files, [name]);
});

test("a list over the limit keeps the first files that fit and counts the others", () => {
  // Control characters and wide characters take more bytes than they count as characters.
  const files = Array.from({ length: 2000 }, (_, i) => `${String(i).padStart(4, "0")}${i % 2 ? "\u0001" : "€"}`);
  const finding = parsed(clash(files.toReversed()));
  const kept = finding.files.length;
  assert.ok(kept > 0 && kept < files.length);
  assert.deepEqual(finding.files, files.slice(0, kept));
  assert.equal(finding.omittedFiles, files.length - kept);
  const oneMore = { ...commits, files: files.slice(0, kept + 1), omittedFiles: files.length - kept - 1 };
  assert.ok(Buffer.byteLength(JSON.stringify(oneMore)) > MAX_CONFLICT_FINDING_BYTES);
});

test("a list that fills the limit exactly is kept whole", () => {
  const empty = JSON.stringify({ ...commits, files: [""], omittedFiles: 0 });
  const name = "a".repeat(MAX_CONFLICT_FINDING_BYTES - Buffer.byteLength(empty));
  assert.deepEqual(parsed(clash([name])).files, [name]);
  assert.deepEqual(parsed(clash([`${name}a`])), { ...commits, files: [], omittedFiles: 1 });
});

test("every other result gives no finding", () => {
  const files = ["a.ts"];
  const others: Join[] = [
    { result: { variant: "joined", ...commits }, files },
    { result: { variant: "unmoved" }, files },
    refused("base_rewritten", files),
    refused("join_failed", files),
    refused("base_clashed", files),
    refused("base_clash"),
    refused("base_clash:a.ts"),
    refused("base_clash", []),
  ];
  for (const other of others) assert.equal(conflictFinding(other, commits), null, JSON.stringify(other));
});
