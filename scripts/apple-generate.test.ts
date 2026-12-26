import assert from "node:assert/strict";
import { test } from "node:test";
import { outOfDate } from "./apple-generate.ts";

// Why: no TypeScript job builds the apps, so a new word or a new contract would leave them behind unseen.
test("the apps for Mac and iPhone have the present words and the present contract", () => {
  assert.deepEqual(outOfDate(), [], "Run: node scripts/apple-generate.ts");
});
