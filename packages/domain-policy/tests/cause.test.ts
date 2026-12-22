// causeOf classifies why an item is untrusted for the taint-cost measurement: one class per single kind, else mixed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { causeOf, type UntrustedCause } from "../src/index.ts";

test("causeOf names the one kind of untrusted source, or mixed", () => {
  const single: [UntrustedCause, string][] = [
    ["baseline", "baseline_only"],
    ["pinned_dependency", "pinned_dependencies_only"],
    ["accepted_history", "accepted_history_only"],
    ["third_party", "third_party_content"],
  ];
  for (const [kind, expected] of single) {
    assert.equal(causeOf([kind]), expected);
    assert.equal(causeOf([kind, kind, kind]), expected, "repeats of one kind are still that kind");
  }
  for (const [a] of single)
    for (const [b] of single) if (a !== b) assert.equal(causeOf([a, b]), "mixed", `${a} + ${b}`);
});
