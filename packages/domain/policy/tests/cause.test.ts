// causeOf classifies why an item is untrusted for the taint-cost measurement: one class per single kind, else mixed.
import { describe, expect, it } from "bun:test";
import { causeOf, type UntrustedCause } from "../src/index.ts";

describe("cause", () => {
  it("causeOf names the one kind of untrusted source, or mixed", () => {
    const single: [UntrustedCause, string][] = [
      ["baseline", "baseline_only"],
      ["pinned_dependency", "pinned_dependencies_only"],
      ["accepted_history", "accepted_history_only"],
      ["third_party", "third_party_content"],
    ];
    for (const [kind, expected] of single) {
      expect<unknown>(causeOf([kind])).toBe(expected);
      expect<unknown>(causeOf([kind, kind, kind]), "repeats of one kind are still that kind").toBe(expected);
    }
    for (const [a] of single)
      for (const [b] of single) if (a !== b) expect(causeOf([a, b]), `${a} + ${b}`).toBe("mixed");
  });
});
