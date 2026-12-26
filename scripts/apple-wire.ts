// Writes the Swift types of the answers that the apps for Mac and iPhone read, from the published HTTP contract.
// It knows only the forms that this contract uses and stops at any other, so no part of an answer is lost unseen.
// Swift OpenAPI Generator (1.14.4) refuses this document, because a property schema that is just `false` is no mapping to
// it. It would also bring packages into the apps that they don't need for a few reads.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The reads the apps make. A new one is added here. */
const READS = [
  "GetApproval",
  "GetApprovalMark",
  "GetEntryEvidence",
  "GetInbox",
  "GetSpend",
  "GetTicketQueue",
  "GetWorkReview",
  "ListWork",
];
const DOCUMENT = "packages/contracts/published/http/v1/openapi.public.v1.json";

interface Schema {
  readonly $ref?: string;
  readonly type?: string;
  readonly const?: unknown;
  readonly enum?: readonly string[];
  readonly "x-extensible-enum"?: readonly string[];
  readonly oneOf?: readonly Schema[];
  readonly discriminator?: { readonly propertyName: string };
  readonly items?: Schema;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly patternProperties?: Readonly<Record<string, Schema>>;
}
interface Operation {
  readonly operationId: string;
  readonly parameters?: readonly { readonly name: string; readonly in: string; readonly required: boolean }[];
  readonly responses: Readonly<
    Record<string, { readonly content?: { readonly "application/json"?: { readonly schema: Schema } } }>
  >;
}
interface Document {
  readonly paths: Readonly<Record<string, { readonly get?: Operation }>>;
  readonly components: { readonly schemas: Readonly<Record<string, Schema>> };
}

const WORDS = new Set(["case", "default", "extension", "operator", "public", "return", "repeat", "in", "is", "as"]);
const camel = (text: string) => text.toLowerCase().replace(/[-_]+(\w)/g, (_, letter: string) => letter.toUpperCase());
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const name = (text: string) => {
  const lower =
    /^[A-Z0-9_]+$/.test(text) || /[-_]/.test(text) ? camel(text) : text.charAt(0).toLowerCase() + text.slice(1);
  return WORDS.has(lower) ? `\`${lower}\`` : lower;
};
const indent = (lines: readonly string[]) => lines.map((line) => (line ? `  ${line}` : line));

/** A type to name where a value stands, and what has to be declared for it in the same place. */
interface Written {
  readonly type: string;
  readonly declares: readonly string[];
}

export function wireSwift(root: string): string {
  const document: Document = JSON.parse(readFileSync(join(root, DOCUMENT), "utf8"));
  const { schemas } = document.components;
  const wanted: string[] = [];

  function reference(ref: string): string {
    const [, schema] = /^#\/components\/schemas\/(\w+)_v1$/.exec(ref) ?? [];
    if (schema === undefined) throw new Error(`Not a schema of version 1: ${ref}`);
    if (!wanted.includes(schema)) wanted.push(schema);
    return schema;
  }

  /** \`called\` is the name for a type that has none of its own. */
  function write(schema: Schema, called: string): Written {
    if (schema.$ref !== undefined) return { type: reference(schema.$ref), declares: [] };
    const values = schema.enum ?? schema["x-extensible-enum"];
    if (values) {
      const cases = values.map((value) => {
        const label = name(value);
        return label.replaceAll("`", "") === value ? `  case ${label}` : `  case ${label} = "${value}"`;
      });
      return { type: `Open<${called}>`, declares: [`enum ${called}: String, Sendable {`, ...cases, "}"] };
    }
    if (schema.oneOf) return { type: called, declares: union(schema, schema.oneOf, called) };
    switch (schema.type) {
      case "string":
        return { type: "String", declares: [] };
      case "integer":
        return { type: "Int", declares: [] };
      case "boolean":
        return { type: "Bool", declares: [] };
      case "array": {
        if (!schema.items) break;
        const { type, declares } = write(schema.items, called.replace(/ies$/, "y").replace(/s$/, ""));
        return { type: `[${type}]`, declares };
      }
      case "object": {
        const [values, ...others] = Object.values(schema.patternProperties ?? {});
        if (values && !others.length) {
          const { type, declares } = write(values, called);
          return { type: `[String: ${type}]`, declares };
        }
        return { type: called, declares: object(schema, called) };
      }
    }
    if (schema.const !== undefined) return { type: typeof schema.const === "number" ? "Int" : "String", declares: [] };
    throw new Error(`The Swift writer doesn't know this form (${called}): ${JSON.stringify(schema).slice(0, 200)}`);
  }

  function object({ properties = {}, required = [] }: Schema, called: string, leaveOut?: string): string[] {
    const inner: string[] = [];
    const fields = Object.entries(properties).flatMap(([key, schema]) => {
      if (key === leaveOut) return [];
      const written = write(schema, upper(key) === called ? `${upper(key)}Value` : upper(key));
      inner.push(...indent(written.declares));
      return [
        `  let ${key === name(key).replaceAll("`", "") ? name(key) : key}: ${written.type}${required.includes(key) ? "" : "?"}`,
      ];
    });
    return [`struct ${called}: Decodable, Sendable {`, ...fields, ...inner, "}"];
  }

  /** A newer server may send a variant that this app doesn't know. It is kept as \`other\`, never dropped. */
  function union({ discriminator }: Schema, options: readonly Schema[], called: string): string[] {
    const key = discriminator?.propertyName;
    if (key === undefined) throw new Error(`No discriminator: ${called}`);
    const cases: string[] = [];
    const decodes: string[] = [];
    const inner: string[] = [];
    for (const option of options) {
      const value = option.properties?.[key]?.const;
      if (typeof value !== "string") throw new Error(`No ${key}: ${called}`);
      const label = name(value);
      const type = upper(label.replaceAll("`", ""));
      const fields = Object.keys(option.properties ?? {}).filter((each) => each !== key);
      cases.push(fields.length ? `  case ${label}(${type})` : `  case ${label}`);
      decodes.push(`    case "${value}": self = .${label}${fields.length ? `(try ${type}(from: decoder))` : ""}`);
      if (fields.length) inner.push(...indent(object(option, type, key)));
    }
    return [
      `enum ${called}: Decodable, Sendable {`,
      ...cases,
      "  case other(String)",
      "  init(from decoder: any Decoder) throws {",
      `    switch try decoder.variant("${key}") {`,
      ...decodes,
      "    case let value: self = .other(value)",
      "    }",
      "  }",
      ...inner,
      "}",
    ];
  }

  const reads = Object.entries(document.paths)
    .flatMap(([path, { get }]) => (get && READS.includes(get.operationId) ? [{ path, get }] : []))
    .toSorted((a, b) => a.get.operationId.localeCompare(b.get.operationId));
  if (reads.length !== READS.length) throw new Error("The contract lacks a read that the apps make.");
  const functions = reads.map(({ path, get }) => {
    const answer = get.responses["200"]?.content?.["application/json"]?.schema.$ref;
    if (answer === undefined) throw new Error(`No answer: ${get.operationId}`);
    const parameters = get.parameters ?? [];
    const takes = parameters.map(({ name, required }) => `${name}: String${required ? "" : "? = nil"}`);
    const filled = path.replace(/\{(\w+)\}/g, (_, key: string) => `\\(segment(${key}))`);
    const query = parameters.filter((parameter) => parameter.in === "query");
    const pairs = query.length ? `[${query.map(({ name }) => `("${name}", ${name})`).join(", ")}]` : "[]";
    return [
      `  static func ${name(get.operationId)}(${takes.join(", ")}) -> Read<${reference(answer)}> {`,
      `    Read(path: "${filled}", query: ${pairs})`,
      "  }",
    ];
  });

  const types: string[] = [];
  for (let next = 0; next < wanted.length; next += 1) {
    const called = wanted[next] ?? "";
    const schema = schemas[`${called}_v1`];
    if (!schema) throw new Error(`No schema: ${called}`);
    if (called === "Instant") types.push("typealias Instant = Date");
    else {
      const { type, declares } = write(schema, declaresOwn(schema) ? called : `${called}Value`);
      if (type === called) types.push(...declares);
      else types.push(...declares, `typealias ${called} = ${type}`);
    }
    types.push("");
  }
  return `// Written by scripts/apple-generate.ts from the published HTTP contract. Don't edit it.
import FactoryModel
import Foundation

enum Wire {
${indent([...types])
  .join("\n")
  .trimEnd()}
}

extension Wire {
${functions.flat().join("\n")}
}
`;
}

/** Whether a schema becomes a type with a declaration. The others get another name for a type that is there. */
const declaresOwn = (schema: Schema) =>
  schema.oneOf !== undefined || (schema.type === "object" && schema.patternProperties === undefined);
