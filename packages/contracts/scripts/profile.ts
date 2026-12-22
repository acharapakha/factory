// The wire profile (spec §6): the authoring meta-schema, the §6.1 lint rules, and schema validity
// (every $ref resolves; the $id matches the file, which also makes it unique). Dev-only.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { Finding } from "./checks.ts";
import { type Authored, isObject, type Json, type JsonObject, loadSchemas, parseId } from "./schemas.ts";

export const DIALECT = "https://json-schema.org/draft/2020-12/schema";

/** The closed format list (§6.5). */
export const FORMATS = ["date-time", "uri", "uuid"] as const;

/** The x-factory annotations (§6.3); Ajv registers each as annotation-only. */
export const ANNOTATIONS = [
  "x-factory-brand",
  "x-factory-generic",
  "x-factory-set",
  "x-factory-open",
  "x-factory-map",
  "x-factory-digest",
] as const;

/** Keywords allowed anywhere (§6.1, left column), apart from those with rules of their own. */
const ALLOWED = new Set<string>([
  "$id",
  "$schema",
  "title",
  "description",
  "$comment",
  "examples",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "minItems",
  "maxItems",
  "uniqueItems",
  "enum",
  "const",
  "oneOf",
  "discriminator",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "$ref",
  ...ANNOTATIONS,
]);

/** Forbidden keywords that have a rule of their own; every other unknown keyword is `keyword-not-allowed`. */
const OWN_RULE: ReadonlyMap<string, string> = new Map([
  ["$defs", "no-local-defs"],
  ["definitions", "no-local-defs"],
  ["anyOf", "tagged-unions-only"],
  ["not", "tagged-unions-only"],
  ["exclusiveMinimum", "no-exclusive-bounds"],
  ["exclusiveMaximum", "no-exclusive-bounds"],
]);

const TYPES = new Set(["string", "number", "integer", "boolean", "object", "array"]);

const meta = (() => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  return ajv.compile(JSON.parse(readFileSync(join(import.meta.dirname, "authoring.schema.json"), "utf8")));
})();

/** Ajv's own meta-schema check (standard 2020-12 validity), in strict mode as the generator runs it. */
const standard = new Ajv2020({ strict: true, allErrors: true });

function at(path: string): string {
  return path === "" ? "the root" : path;
}

/** The §6.1 rules over one schema node and, recursively, its subschemas. */
function lintNode(
  node: JsonObject,
  path: string,
  isRoot: boolean,
  report: (rule: string, what: string, fix: string) => void,
): void {
  const where = at(path);
  const isMap = node["x-factory-map"] !== undefined;

  for (const key of Object.keys(node)) {
    const own = OWN_RULE.get(key);
    if (own === "no-local-defs") {
      report(own, `${where} has ${key}`, "Move each named shape to its own file and $ref it by URN");
    } else if (own === "tagged-unions-only") {
      report(own, `${where} uses ${key}`, 'Use oneOf of closed objects tagged by a "variant" const');
    } else if (own === "no-exclusive-bounds") {
      report(own, `${where} uses ${key}, whose type differs between drafts`, "Use minimum or maximum");
    } else if (key.startsWith("x-") && !ALLOWED.has(key)) {
      report("annotation-unknown", `${where} has the annotation ${key}`, `Use one of ${ANNOTATIONS.join(", ")}`);
    } else if (key === "patternProperties" && !isMap) {
      report(
        "keyword-not-allowed",
        `${where} uses patternProperties outside a declared map`,
        "Declare the map with x-factory-map",
      );
    } else if (!ALLOWED.has(key) && key !== "patternProperties") {
      report(
        "keyword-not-allowed",
        `${where} uses ${key}, which is outside the wire profile`,
        "Express the shape with the keywords §6.1 allows",
      );
    }
  }

  if (!isRoot && (node.$schema !== undefined || node.$id !== undefined)) {
    report(
      "root-only",
      `${where} has $schema or $id below the root`,
      "Keep $schema and $id at the root; give a nested shape its own file",
    );
  }

  if (node.$ref !== undefined && Object.keys(node).length > 1) {
    report(
      "ref-alone",
      `${where} has keywords beside $ref`,
      "Leave $ref alone; put the description on the referenced schema",
    );
  }

  const type = node.type;
  if (type !== undefined) {
    const single = typeof type === "string" && TYPES.has(type);
    const nullable =
      Array.isArray(type) &&
      type.length === 2 &&
      typeof type[0] === "string" &&
      TYPES.has(type[0]) &&
      type[1] === "null";
    if (!single && !nullable) {
      report(
        "type-single",
        `${where} has type ${JSON.stringify(type)}`,
        'Use one type, or [T, "null"] when null is a stated value',
      );
    }
  }

  const isObjectType = type === "object" || (Array.isArray(type) && type[0] === "object");
  const isUnion = node.oneOf !== undefined;
  if ((isObjectType || node.properties !== undefined) && !isUnion) {
    const ap = node.additionalProperties;
    if (isMap ? ap === true : ap !== false) {
      report(
        "closed-objects",
        `${where} is an object without additionalProperties: false`,
        "Close the object with additionalProperties: false, or declare a map with x-factory-map",
      );
    }
  } else if (node.additionalProperties !== undefined && node.additionalProperties !== false && !isMap) {
    report(
      "closed-objects",
      `${where} opens additionalProperties`,
      "Close the object with additionalProperties: false",
    );
  }

  if (typeof node.format === "string" && !(FORMATS as readonly string[]).includes(node.format)) {
    report(
      "format-closed",
      `${where} uses the format ${node.format}`,
      `Use one of ${FORMATS.join(", ")}, or a pattern`,
    );
  }

  lintUnion(node, path, report);

  const children: [string, Json | undefined][] = [
    ...Object.entries(isObject(node.properties) ? node.properties : {}).map(([k, v]): [string, Json] => [
      `${path}/properties/${k}`,
      v,
    ]),
    ...Object.entries(isObject(node.patternProperties) ? node.patternProperties : {}).map(([k, v]): [string, Json] => [
      `${path}/patternProperties/${k}`,
      v,
    ]),
    [`${path}/additionalProperties`, node.additionalProperties],
    [`${path}/items`, node.items],
    ...(Array.isArray(node.oneOf) ? node.oneOf : []).map((v, i): [string, Json] => [`${path}/oneOf/${i}`, v]),
  ];
  for (const [childPath, child] of children) {
    if (isObject(child)) lintNode(child, childPath, false, report);
  }
}

/** A oneOf is a union of closed objects, each tagged by a distinct `variant` const (§6.2). */
function lintUnion(node: JsonObject, path: string, report: (rule: string, what: string, fix: string) => void): void {
  const fix =
    'Tag each variant: a closed object with required "variant" and properties.variant.const, plus discriminator: { propertyName: variant }';
  const where = at(path);
  const { oneOf, discriminator } = node;
  if (oneOf === undefined) {
    if (discriminator !== undefined) report("tagged-unions-only", `${where} has a discriminator without oneOf`, fix);
    return;
  }
  if (!isObject(discriminator) || discriminator.propertyName !== "variant" || Object.keys(discriminator).length !== 1) {
    report("tagged-unions-only", `${where} has a oneOf without discriminator: { propertyName: variant }`, fix);
    return;
  }
  const tags = new Set<string>();
  for (const [i, branch] of (Array.isArray(oneOf) ? oneOf : []).entries()) {
    const props = isObject(branch) && isObject(branch.properties) ? branch.properties : undefined;
    const variant = props?.variant;
    const tag = isObject(variant) ? variant.const : undefined;
    const required = isObject(branch) && Array.isArray(branch.required) ? branch.required : [];
    if (typeof tag !== "string" || !required.includes("variant") || tags.has(tag)) {
      report("tagged-unions-only", `${path}/oneOf/${i} is not a variant with its own "variant" const`, fix);
    } else {
      tags.add(tag);
    }
  }
}

/** Every `$ref` value in a schema, with its JSON pointer. */
function refs(node: Json, path: string): [string, string][] {
  if (Array.isArray(node)) return node.flatMap((v, i) => refs(v, `${path}/${i}`));
  if (!isObject(node)) return [];
  return Object.entries(node).flatMap(([k, v]): [string, string][] =>
    k === "$ref" && typeof v === "string" ? [[path, v]] : refs(v, `${path}/${k}`),
  );
}

/** Meta-schema, §6.1 rules and validity for loaded schemas. */
export function lintSchemas(schemas: readonly Authored[]): Finding[] {
  const findings: Finding[] = [];
  const ids = new Map<string, string>();
  for (const s of schemas) {
    const report = (rule: string, what: string, fix: string): void => {
      findings.push({ check: "profile", rule, file: s.file, what, fix });
    };
    if (!meta(s.schema)) {
      const first = meta.errors?.[0];
      report(
        "meta-schema",
        `${at(first?.instancePath ?? "")} ${first?.message ?? "is invalid"}`,
        "Fix the file to match scripts/authoring.schema.json",
      );
      continue;
    }
    if (!standard.validateSchema(s.schema)) {
      const first = standard.errors?.[0];
      report(
        "meta-schema",
        `${at(first?.instancePath ?? "")} ${first?.message ?? "is invalid"} (JSON Schema 2020-12)`,
        "Fix the keyword",
      );
      continue;
    }
    const id = String(s.schema.$id);
    const parsed = parseId(id);
    if (parsed?.family !== s.family || parsed.name !== s.name) {
      report(
        "id-matches-path",
        `$id ${id} does not match the file's family and name`,
        `Use urn:factory:${s.family}:${s.name}:<major>`,
      );
    }
    // A matching $id is unique: two files cannot share a family folder and a file name.
    ids.set(id, s.file);
    lintNode(s.schema, "", true, report);
  }
  const known = new Set(ids.keys());
  for (const s of schemas) {
    for (const [path, ref] of refs(s.schema, "")) {
      if (!known.has(ref)) {
        findings.push({
          check: "profile",
          rule: "ref-unresolved",
          file: s.file,
          what: `${at(path)} refers to ${ref}, which no schema declares`,
          fix: "Refer to the $id of an authored schema (urn:factory:<family>:<Name>:<major>)",
        });
      }
    }
  }
  return findings;
}

/** The `profile` check: load, meta-schema, lint and validity over `<root>/schemas`. */
export function profile(root: string): readonly Finding[] {
  const loaded = loadSchemas(root);
  return [...loaded.findings, ...lintSchemas(loaded.schemas)];
}
