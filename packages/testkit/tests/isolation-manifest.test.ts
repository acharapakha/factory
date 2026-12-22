import assert from "node:assert/strict";
import { test } from "node:test";
import { unverified } from "../src/isolation-manifest.ts";

// The live project isolation proofs do not check which tables each feature queries.
test("the manifest identifies feature query rights as unverified", () => {
  assert.ok(unverified.includes("Feature query rights"));
});
