import { expect, onTestFinished, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeApps } from "./apple-generate.ts";

// Why: the apps live in another repository, so only this notices when a word or the contract changes in a way that can't
// be written for them any more.
test("what the Mac and iPhone apps take from here can still be written", () => {
  const folder = mkdtempSync(join(tmpdir(), "apps-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  writeApps(folder);
  const read = (path: string) => readFileSync(join(folder, path), "utf8");
  const words = read("FactoryKit/Sources/FactoryModel/generated/Words.swift");
  expect(words).toMatch(/static let sentences/);
  expect(words).toMatch(/"main_repair"/);
  expect(words).toMatch(/"main_red"/);
  expect(words).toMatch(/"main_red_before"/);
  expect(words).toMatch(/"main_red_once"/);
  expect(words).toMatch(/main_unverified/);
  expect(words).toMatch(/checks on the target branch have passed/);
  expect(read("FactoryKit/Sources/FactoryAPI/generated/Wire.swift")).toMatch(/struct WorkStatus\b/);
  expect(JSON.parse(read("FactoryKit/Tests/FactoryModelTests/generated/cases.json"))).toBeTruthy();
  expect(JSON.parse(read("FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json"))).toBeTruthy();
  expect(readdirSync(join(folder, "contract/examples/work/WorkStatus")).length > 0).toBeTruthy();
  expect(read("contract/engine-commit")).toMatch(/^[0-9a-f]{40,64}(-dirty)?\n$/);
});
