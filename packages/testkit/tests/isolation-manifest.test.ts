import { describe, expect, it } from "bun:test";
import { unverified } from "@acharapakha/factory-testkit/isolation-manifest";

describe("isolation manifest", () => {
  // The live project isolation proofs do not check which tables each feature queries.
  it("the manifest identifies feature query rights as unverified", () => {
    expect(unverified.includes("Feature query rights")).toBeTruthy();
  });
});
