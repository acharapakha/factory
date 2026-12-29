import { expect, test } from "bun:test";
import { unverified } from "@acharapakha/factory-testkit/isolation-manifest";

// The live project isolation proofs do not check which tables each feature queries.
test("the manifest identifies feature query rights as unverified", () => {
  expect(unverified.includes("Feature query rights")).toBeTruthy();
});
