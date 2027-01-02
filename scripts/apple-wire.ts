// Writes the Swift types of what the apps for Mac and iPhone read and send, from the published HTTP contract.
// It knows only the forms that this contract uses and stops at any other, so no part of an answer is lost unseen.
// Swift OpenAPI Generator (1.14.4) refuses this document, because a property schema that is just `false` is no mapping to
// it. It would also bring packages into the apps that they don't need for a few calls.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The reads the apps make. A new one is added here. */
const READS = [
  "GetApproval",
  "GetApprovalMark",
  "GetApprovalQuestion",
  "GetCapabilities",
  "GetCommand",
  "GetEntryEvidence",
  "GetInbox",
  "GetProjectCapabilities",
  "GetSpend",
  "GetTicket",
  "GetTicketQueue",
  "GetWorkReview",
  "GetWorkStatus",
  "GetWriterConversation",
  "ListInstanceProjects",
  "ListWork",
];
/**
 * The commands they send. All of them answer with a receipt. The optional `supersedesCommandId` is left out of each: the
 * apps never correct an earlier command, they wait for its end.
 */
const WRITES = [
  "CancelWork",
  "ControlProjectLifecycle",
  "IssueApprovalChallenge",
  "ResumeWork",
  "StopWork",
  "SubmitApprovalDecision",
  "SubmitIntake",
  "SubmitSteer",
  "WithdrawApproval",
];
/** What they ask for in plain JSON. The answer is the state of the request, and no receipt. */
const REQUESTS = ["RequestProject"];
const DOCUMENTS = ["public", "instance"].map((name) => `packages/contracts/published/http/v1/openapi.${name}.v1.json`);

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
interface Content {
  readonly content?: { readonly "application/json"?: { readonly schema: Schema } };
}
interface Operation {
  readonly operationId: string;
  readonly parameters?: readonly { readonly name: string; readonly in: string; readonly required: boolean }[];
  readonly requestBody?: Content;
  readonly responses: Readonly<Record<string, Content>>;
}
interface Document {
  readonly paths: Readonly<Record<string, { readonly get?: Operation; readonly post?: Operation }>>;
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
  const documents = DOCUMENTS.map((path): Document => JSON.parse(readFileSync(join(root, path), "utf8")));
  const paths = documents.flatMap((document) => Object.entries(document.paths));
  const schemas: Document["components"]["schemas"] = Object.assign({}, ...documents.map((d) => d.components.schemas));
  const wanted: string[] = [];
  /** What is sent, with all its parts. */
  const sent = new Set<string>();
  /** The schema that is being written. */
  let current = "";
  const form = () => (sent.has(current) ? "Codable" : "Decodable");

  function reference(ref: string): string {
    const [, schema] = /^#\/components\/schemas\/(\w+)_v1$/.exec(ref) ?? [];
    if (schema === undefined) throw new Error(`Not a schema of version 1: ${ref}`);
    if (!wanted.includes(schema)) wanted.push(schema);
    if (sent.has(current)) sent.add(schema);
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
    return [`struct ${called}: ${form()}, Sendable {`, ...fields, ...inner, "}"];
  }

  /** A newer server may send a variant that this app doesn't know. It is kept as \`other\`, never dropped. */
  function union({ discriminator }: Schema, options: readonly Schema[], called: string): string[] {
    const key = discriminator?.propertyName;
    if (key === undefined) throw new Error(`No discriminator: ${called}`);
    const cases: string[] = [];
    const decodes: string[] = [];
    const encodes: string[] = [];
    const inner: string[] = [];
    for (const option of options) {
      const value = option.properties?.[key]?.const;
      if (typeof value !== "string") throw new Error(`No ${key}: ${called}`);
      const label = name(value);
      const type = upper(label.replaceAll("`", ""));
      const fields = Object.keys(option.properties ?? {}).filter((each) => each !== key);
      cases.push(fields.length ? `  case ${label}(${type})` : `  case ${label}`);
      decodes.push(`    case "${value}": self = .${label}${fields.length ? `(try ${type}(from: decoder))` : ""}`);
      encodes.push(
        fields.length
          ? `    case .${label}(let value):\n      try encoder.variant("${key}", "${value}")\n      try value.encode(to: encoder)`
          : `    case .${label}: try encoder.variant("${key}", "${value}")`,
      );
      if (fields.length) inner.push(...indent(object(option, type, key)));
    }
    return [
      `enum ${called}: ${form()}, Sendable {`,
      ...cases,
      "  case other(String)",
      "  init(from decoder: any Decoder) throws {",
      `    switch try decoder.variant("${key}") {`,
      ...decodes,
      "    case let value: self = .other(value)",
      "    }",
      "  }",
      ...(sent.has(current)
        ? [
            "  func encode(to encoder: any Encoder) throws {",
            "    switch self {",
            ...encodes,
            `    case .other(let value): try encoder.variant("${key}", value)`,
            "    }",
            "  }",
          ]
        : []),
      ...inner,
      "}",
    ];
  }

  const reads = paths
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

  const writes = paths
    .flatMap(([path, { post }]) => (post && WRITES.includes(post.operationId) ? [{ path, post }] : []))
    .toSorted((a, b) => a.post.operationId.localeCompare(b.post.operationId));
  if (writes.length !== WRITES.length) throw new Error("The contract lacks a command that the apps send.");
  const sends = writes.map(({ path, post }) => {
    const body = post.requestBody?.content?.["application/json"]?.schema;
    const command = schemas[/\w+$/.exec(body?.$ref ?? "")?.[0] ?? ""];
    const { schemaId, payload } = command?.properties ?? {};
    const receipt = post.responses["202"]?.content?.["application/json"]?.schema.$ref;
    if (!payload?.$ref || typeof schemaId?.const !== "string" || !receipt?.endsWith("/CommandReceipt_v1"))
      throw new Error(`Not a command: ${post.operationId}`);
    const type = reference(payload.$ref);
    sent.add(type);
    const optional = body?.required?.includes("expectedRevision") ? "" : "? = nil";
    const parameters = (post.parameters ?? []).map(({ name }) => `${name}: String`);
    const filled = path.replace(/\{(\w+)\}/g, (_, key: string) => `\\(segment(${key}))`);
    return [
      `  static func ${name(post.operationId)}(${parameters.join(", ")}, command: UUID, expectedRevision: String${optional}, payload: ${type}) -> Write<${type}> {`,
      `    Write(operation: "${post.operationId}", path: "${filled}", body: .init(command, "${schemaId.const}", expectedRevision, payload))`,
      "  }",
    ];
  });

  const requests = paths
    .flatMap(([path, { post }]) => (post && REQUESTS.includes(post.operationId) ? [{ path, post }] : []))
    .toSorted((a, b) => a.post.operationId.localeCompare(b.post.operationId));
  if (requests.length !== REQUESTS.length) throw new Error("The contract lacks a request that the apps send.");
  const asks = requests.map(({ path, post }) => {
    const body = post.requestBody?.content?.["application/json"]?.schema.$ref;
    const answer = post.responses["202"]?.content?.["application/json"]?.schema.$ref;
    if (body === undefined || answer === undefined || post.parameters?.length)
      throw new Error(`Not a plain request: ${post.operationId}`);
    const type = reference(body);
    sent.add(type);
    return [
      `  static func ${name(post.operationId)}(_ body: ${type}) -> Ask<${type}, ${reference(answer)}> {`,
      `    Ask(operation: "${post.operationId}", path: "${path}", body: body)`,
      "  }",
    ];
  });

  const types: string[] = [];
  for (let next = 0; next < wanted.length; next += 1) {
    const called = wanted[next] ?? "";
    current = called;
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
${[...functions, ...sends, ...asks].flat().join("\n")}
}
`;
}

/** Whether a schema becomes a type with a declaration. The others get another name for a type that is there. */
const declaresOwn = (schema: Schema) =>
  schema.oneOf !== undefined || (schema.type === "object" && schema.patternProperties === undefined);
