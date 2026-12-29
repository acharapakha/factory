import { expect, test } from "bun:test";
import { attempt, itemId, prior, read, resolver, run } from "./shipping-fixture.ts";

// A correction by a different provider must exclude both providers from review.
test("a change that another provider corrected names both writers without helpers", async () => {
  const db = read({
    returns: async () => [{ kind: "sent_back", approvalId: "yes", recordId: "owner", number: 1 }],
    itemAttemptUsage: async () => [attempt(prior, "earlier")],
    traversalRuns: async (_, id) => (id === "earlier" ? [prior] : [run]),
  });
  const review = await resolver().reviewed(itemId, "review", db);
  expect(review?.writers.delegated).toBe(false);
  expect(review?.writers.providers.toSorted()).toEqual(["claude", "codex"]);
});
