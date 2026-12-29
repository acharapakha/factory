import { describe, expect, it } from "bun:test";
import { operations } from "@acharapakha/factory-contracts/operations";
import catalogue from "../documents/catalogue.json" with { type: "json" };

describe("operations", () => {
  // Why: A missing route in the catalogue would make a served operation undiscoverable.
  it("exports route metadata for every served HTTP operation", () => {
    expect<unknown>(
      operations.map(({ operationId, method, path, scope, status }) => ({ operationId, method, path, scope, status })),
    ).toStrictEqual(
      catalogue.operations.map(({ operationId, method, path, scope, status }) => ({
        operationId,
        method,
        path,
        scope,
        status,
      })),
    );
    expect<unknown>(
      operations.flatMap(({ operationId, input }) =>
        input && "schemaId" in input ? [[operationId, input.schemaId]] : [],
      ),
    ).toStrictEqual(
      catalogue.operations.flatMap((operation) =>
        "inputSchemaId" in operation ? [[operation.operationId, operation.inputSchemaId]] : [],
      ),
    );
  });

  // Why: The published caller list must agree across the read and its command.
  it("the return read and command name the same callers as the approval decision", () => {
    const actors = (id: string) => catalogue.operations.find(({ operationId }) => operationId === id)?.actors;
    for (const id of ["GetApprovalReturns", "SendBackApproval"])
      expect(actors(id)).toStrictEqual(actors("SubmitApprovalDecision"));
  });
});
