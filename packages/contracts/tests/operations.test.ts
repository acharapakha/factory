import assert from "node:assert/strict";
import { test } from "node:test";
import { operations } from "@acharapakha/factory-contracts/operations";
import catalogue from "../documents/catalogue.json" with { type: "json" };

test("exports route metadata for every served HTTP operation", () => {
  assert.deepEqual(
    operations,
    catalogue.operations.map(({ operationId, method, path, scope, status }) => ({
      operationId,
      method,
      path,
      scope,
      status,
    })),
  );
});
