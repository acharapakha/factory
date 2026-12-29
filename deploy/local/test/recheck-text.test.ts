import { describe, expect, it } from "bun:test";
import { recheckText } from "../recheck-text.ts";

const ids = ["project", "operation"] as const;
const found = { repository: "org/repo", branch: "factory/item", commit: "b".repeat(40), planned: "a".repeat(40) };

describe("recheck text", () => {
  // Why: the owner decides from this text alone. It must not offer an answer that would be refused.
  it("a found push is shown with the answers that are possible and what they mean", () => {
    const text = (acceptable: boolean) =>
      recheckText(ids, "needs_owner", { changed: false, recorded: true, found: { ...found, acceptable } });
    expect(text(true)).toMatch(new RegExp(`recheck project operation accept ${found.commit}`));
    for (const shown of [text(true), text(false)]) {
      for (const fact of Object.values(found)) expect(shown.includes(fact), fact).toBeTruthy();
      expect(shown).toMatch(/recheck project operation by-hand b{40}/);
      expect(shown).toMatch(/the ticket keeps its status, and the factory opens no pull request/);
    }
    expect(text(false)).not.toMatch(/recheck project operation accept/);
  });

  // Why: a plain recheck can settle an operation as well. The owner has to learn at once whether it did.
  it("the first line says whether the recheck settled, recorded or only looked", () => {
    const first = (
      ...[outcome, did, answer]: [
        Parameters<typeof recheckText>[1],
        "changed" | "recorded" | "nothing",
        ("accept" | "by-hand")?,
      ]
    ) =>
      recheckText(ids, outcome, {
        changed: did === "changed",
        recorded: did !== "nothing",
        found: null,
        ...(answer && { answer: { answer, commit: found.commit } }),
      }).split("\n")[0];
    expect(first("settled", "changed") ?? "").toMatch(/^Settled\./);
    expect(first("settled", "nothing") ?? "").toMatch(/^Only looked\. .*settled before/);
    expect(first("settled", "recorded") ?? "").toMatch(/^Recorded what the check found\. .*settled before/);
    expect(first("needs_owner", "nothing") ?? "").toMatch(/^Only looked\. .*not settled/);
    expect(first("pending", "recorded") ?? "").toMatch(/^Recorded what the check found\. .*not settled/);
    expect(first("needs_owner", "changed", "by-hand") ?? "").toMatch(/^Your answer is stored\. .*not settled/);
    expect(first("changed", "recorded", "accept") ?? "").toMatch(/^Your answer was not stored\./);
  });
});
