import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { writeApps } from "./apple-generate.ts";

// Why: the apps live in another repository, so only this notices when a word or the contract changes in a way that can't
// be written for them any more.
test("what the Mac and iPhone apps take from here can still be written", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "apps-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeApps(folder);
  const read = (path: string) => readFileSync(join(folder, path), "utf8");
  const words = read("FactoryKit/Sources/FactoryModel/generated/Words.swift");
  assert.match(words, /static let sentences/);
  assert.match(words, /"main_repair"/);
  assert.match(words, /"main_red"/);
  assert.match(words, /"main_red_before"/);
  assert.match(words, /"main_red_once"/);
  assert.match(words, /main_unverified/);
  assert.match(words, /checks on the target branch have passed/);
  assert.match(read("FactoryKit/Sources/FactoryAPI/generated/Wire.swift"), /struct WorkStatus\b/);
  assert.ok(JSON.parse(read("FactoryKit/Tests/FactoryModelTests/generated/cases.json")));
  assert.ok(JSON.parse(read("FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json")));
  assert.ok(readdirSync(join(folder, "contract/examples/work/WorkStatus")).length > 0);
  assert.match(read("contract/engine-commit"), /^[0-9a-f]{40,64}(-dirty)?\n$/);
});
