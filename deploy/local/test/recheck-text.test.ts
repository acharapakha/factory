import assert from "node:assert/strict";
import { test } from "node:test";
import { recheckText } from "../recheck-text.ts";

const ids = ["project", "operation"] as const;
const found = { repository: "org/repo", branch: "factory/item", commit: "b".repeat(40), planned: "a".repeat(40) };

// Why: the owner decides from this text alone. It must not offer an answer that would be refused.
test("a found push is shown with the answers that are possible and what they mean", () => {
  const text = (acceptable: boolean) =>
    recheckText(ids, "needs_owner", { changed: false, found: { ...found, acceptable } });
  assert.match(text(true), new RegExp(`recheck project operation accept ${found.commit}`));
  for (const shown of [text(true), text(false)]) {
    for (const fact of Object.values(found)) assert.ok(shown.includes(fact), fact);
    assert.match(shown, /recheck project operation by-hand b{40}/);
    assert.match(shown, /the ticket keeps its status, and the factory opens no pull request/);
  }
  assert.doesNotMatch(text(false), /recheck project operation accept/);
});

// Why: a plain recheck can settle an operation as well. The owner has to learn at once whether it did.
test("the first line says whether the recheck settled, recorded or only looked", () => {
  const first = (
    ...[outcome, changed, answer]: [Parameters<typeof recheckText>[1], boolean, ("accept" | "by-hand")?]
  ) =>
    recheckText(ids, outcome, {
      changed,
      found: null,
      ...(answer && { answer: { answer, commit: found.commit } }),
    }).split("\n")[0];
  assert.match(first("settled", true) ?? "", /^Settled\./);
  assert.match(first("settled", false) ?? "", /^Only looked\. .*settled before/);
  assert.match(first("needs_owner", false) ?? "", /^Only looked\. .*not settled/);
  assert.match(first("pending", true) ?? "", /^Recorded what the check found\. .*not settled/);
  assert.match(first("needs_owner", true, "by-hand") ?? "", /^Your answer is stored\. .*not settled/);
  assert.match(first("changed", false, "accept") ?? "", /^Your answer was not stored\./);
});
