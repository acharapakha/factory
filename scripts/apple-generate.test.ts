import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import type { projectText } from "../packages/contracts/src/words/index.ts";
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

  // Why: the apps' boards have only these words. Their code, in factory-apple, picks the sentence by the facts named for
  // the state and fills in {hosts}. Doing the same here must give the terminal's answer.
  it.each(["setting_up", "starting", "ready", "down", "paused", "archived"])(
    "the apps can say which network addresses an addition allowed: %s",
    (state) => {
      const words = wordsSwift();
      const rows: { row: Parameters<typeof projectText>[0]; text: string }[] = JSON.parse(wordCases()).projects.rows;
      expect(words).toMatch(new RegExp(`^    "${state}": \\[.*"hosts", "noHosts"\\],$`, "m"));
      for (const [fact, hosts, says] of [
        ["hosts", "docs.example.org, registry.npmjs.org", /etwork addresses .*: \{hosts\}\.$/],
        ["noHosts", "", /No network address /],
      ] as const) {
        const sentence = words.match(new RegExp(`^    "${state}\\.${fact}": "(.*)",$`, "m"))?.[1] ?? "";
        expect(sentence).toMatch(says);
        const answers = rows.filter(
          ({ row }) => row.state === state && !row.problem && row.found?.approvedHosts?.join(", ") === hosts,
        );
        expect(answers.map(({ text }) => text)).toStrictEqual([sentence.replace("{hosts}", hosts)]);
      }
    },
  );
});
