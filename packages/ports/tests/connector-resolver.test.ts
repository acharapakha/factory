import { describe, expect, it } from "bun:test";

describe("connector resolver", () => {
  // Why: a resolver type import must not add code to its caller.
  it("the public resolver entry is type-only", async () => {
    expect(Object.keys(await import("@acharapakha/factory-ports/connector-resolver"))).toStrictEqual([]);
  });
});
