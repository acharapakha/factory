// Activity I/O shapes: every input and result of every Temporal declaration in documents/catalogue.json
// resolves to one authored schema, with a generated validator, and no node of it (or of what it refers
// to) admits an arbitrary value.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { authorityFields, closureGaps, type Published } from "../scripts/authority.ts";
import { expand } from "../scripts/generate.ts";
import { type JsonObject, loadSchemas, parseId } from "../scripts/schemas.ts";
import * as contracts from "../src/index.ts";

const PACKAGE = resolve(import.meta.dirname, "..");

interface CatalogueDeclaration {
  readonly id: string;
  readonly input: string;
  readonly output: readonly string[];
}

interface Catalogue {
  readonly declarations: readonly CatalogueDeclaration[];
}

function loadCatalogue(): Catalogue {
  return JSON.parse(readFileSync(join(PACKAGE, "documents", "catalogue.json"), "utf8")) as Catalogue;
}

/** The published (expanded) form of every authored schema, by $id. */
const published: Published = new Map(expand(loadSchemas(PACKAGE).schemas).map((s) => [String(s.schema.$id), s.schema]));

describe("activity io", () => {
  // Why: a declaration whose input or result has no schema cannot be checked at the activity boundary,
  // so a worker could accept or return any value.
  it("every declared input and result resolves to a schema with a generated validator", () => {
    const schemas = published;
    const exported: Readonly<Record<string, unknown>> = contracts;
    const { declarations } = loadCatalogue();
    expect(declarations.length > 0, "catalogue must contain Temporal declarations").toBeTruthy();
    const missing: string[] = [];
    for (const decl of declarations) {
      for (const schemaId of [decl.input, ...decl.output]) {
        const parsed = parseId(schemaId);
        const name = parsed?.name ?? "";
        if (!schemas.has(schemaId) || typeof exported[`validate${name}`] !== "function") {
          missing.push(`${decl.id}: ${schemaId}`);
        }
      }
    }
    expect(missing).toStrictEqual([]);
  });

  // Why: an untyped node, an open map or an unpinned generic is a `payload: unknown` by another name; it lets
  // arbitrary data cross the activity boundary.
  it("no declared input or result, through its references, admits an arbitrary value", () => {
    const schemas = published;
    const { declarations } = loadCatalogue();
    const ids = new Set(declarations.flatMap((d) => [d.input, ...d.output]));
    expect([...ids].flatMap((id) => closureGaps(schemas, id))).toStrictEqual([]);
  });

  // Why: the closure check must catch each escape it names, or the test above proves nothing.
  it("the closure check refuses an open map, a typed additionalProperties, an untyped node and an unpinned generic", () => {
    const T = "urn:factory:t";
    const shape = (name: string, body: JsonObject): [string, JsonObject] => [
      `${T}:${name}:1`,
      { $id: `${T}:${name}:1`, title: name, ...body },
    ];
    const schemas: Published = new Map([
      shape("Open", { type: "object", additionalProperties: { type: "string" } }),
      shape("Untyped", { type: "object", additionalProperties: false, properties: { x: { description: "any" } } }),
      shape("Items", { type: "array" }),
      shape("Arg", { type: "string" }),
      shape("Other", { type: "string" }),
      shape("BoxOfArg", {
        type: "object",
        additionalProperties: false,
        properties: { schemaId: { const: `${T}:Other:1` } },
      }),
      shape("UsesBox", { type: "object", additionalProperties: false, properties: { b: { $ref: `${T}:BoxOfArg:1` } } }),
    ]);
    for (const name of ["Open", "Untyped", "Items", "UsesBox"]) {
      expect(closureGaps(schemas, `${T}:${name}:1`), name).not.toStrictEqual([]);
    }
  });

  // Why: an activity input that admits an authority field through a map key or an open object lets the caller
  // choose its own actor, project, fence, labels or approvals (the tool catalogue's input-authority rule).
  // Fields the design declares by name (a fence, a project) are the declared inputs and stay allowed.
  it("no declared input admits an authority field through a pattern or an open object", () => {
    const schemas = published;
    const { declarations } = loadCatalogue();
    const inputs = new Set(declarations.map((d) => d.input));
    expect([...inputs].flatMap((id) => authorityFields(schemas, id, { byName: false }))).toStrictEqual([]);
  });
});
