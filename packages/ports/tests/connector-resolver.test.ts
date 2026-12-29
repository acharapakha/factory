import { expect, test } from "bun:test";

// Why: a resolver type import must not add code to its caller.
test("the public resolver entry is type-only", async () => {
  expect(Object.keys(await import("@acharapakha/factory-ports/connector-resolver"))).toStrictEqual([]);
});
