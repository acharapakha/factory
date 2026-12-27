import assert from "node:assert/strict";
import { test } from "node:test";
import { operations } from "@acharapakha/factory-contracts/operations";
import catalogue from "../documents/catalogue.json" with { type: "json" };

test("exports route metadata for every served HTTP operation", () => {
  assert.deepEqual(
    operations.map(({ operationId, method, path, scope, status }) => ({ operationId, method, path, scope, status })),
    catalogue.operations.map(({ operationId, method, path, scope, status }) => ({
      operationId,
      method,
      path,
      scope,
      status,
    })),
  );
  assert.deepEqual(
    operations.flatMap<[string, string]>((operation) => {
      const { operationId, input } = operation;
      if ("jsonBodySchemaId" in operation) return [[operationId, operation.jsonBodySchemaId]];
      return input && "schemaId" in input ? [[operationId, input.schemaId]] : [];
    }),
    catalogue.operations.flatMap((operation) =>
      "inputSchemaId" in operation ? [[operation.operationId, operation.inputSchemaId]] : [],
    ),
  );
});
