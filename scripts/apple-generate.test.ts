import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { wireSwift } from "./apple-wire.ts";
import { wordCases, wordsSwift } from "./apple-words.ts";

describe("apple generate", () => {
  // Why: the apps live in another repository, so only this notices when a word or the contract changes in a way that can't
  // be written for them any more.
  it("what the Mac and iPhone apps take from here can still be written", () => {
    const words = wordsSwift();
    expect(words).toMatch(/static let sentences/);
    expect(words).toMatch(/"main_repair"/);
    expect(words).toMatch(/"main_red"/);
    expect(words).toMatch(/"main_red_before"/);
    expect(words).toMatch(/"main_red_once"/);
    expect(words).toMatch(/main_unverified/);
    expect(words).toMatch(/checks on the target branch have passed/);
    expect(wireSwift(join(import.meta.dirname, ".."))).toMatch(/struct WorkStatus\b/);
    expect(JSON.parse(wordCases())).toBeTruthy();
  });
});
