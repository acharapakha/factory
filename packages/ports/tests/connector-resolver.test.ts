import assert from "node:assert/strict";
import { test } from "node:test";

// Why: a resolver type import must not add code to its caller.
test("the public resolver entry is type-only", async () => {
  assert.deepEqual(Object.keys(await import("@acharapakha/factory-ports/connector-resolver")), []);
});
