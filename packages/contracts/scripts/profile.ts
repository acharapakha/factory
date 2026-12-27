// The wire profile: the authoring meta-schema, the allowed-keyword lint rules, and schema validity
// (every $ref resolves; the $id matches the file, which also makes it unique). Dev-only.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { Finding } from "./checks.ts";
import { contentFreeMachine } from "./machine.ts";
import { type Authored, isObject, type JsonObject, loadSchemas, parseId, subschemas } from "./schemas.ts";
import { settingsIds } from "./settings-ids.ts";
import { ANNOTATIONS, FORMATS } from "./vocabulary.ts";

export { ANNOTATIONS, FORMATS };

export const DIALECT = "https://json-schema.org/draft/2020-12/schema";

/** Keywords allowed anywhere (the profile's allowed list), apart from those with rules of their own. */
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
  "maxProperties",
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

const FORMAT_SET: ReadonlySet<string> = new Set(FORMATS);

/** Value rule: an instant has exactly the spelling of Date.prototype.toISOString. */
export const INSTANT_PATTERN = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$";

/** Value rule: an opaque identifier, ASCII only. */
export const ID_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$";

/** Integers are bounded to ±(2^53−1) (I-JSON, RFC 7493). */
export const MAX_SAFE = 9007199254740991;

/**
 * The kernel brands a schema may carry, with the wire shape each brands: an opaque string ID, or a
 * non-negative safe integer. The kernel's Instant (epoch milliseconds) is not a wire type; instants
 * travel as the common Instant string.
 */
const KERNEL_BRANDS: ReadonlyMap<string, "id" | "count"> = new Map([
  ["ProjectId", "id"],
  ["ItemId", "id"],
  ["AssignmentId", "id"],
  ["RunId", "id"],
  ["AttemptId", "id"],
  ["CommandId", "id"],
  ["TurnSeq", "count"],
]);

/** The common shape a `x-factory-digest` field refers to. */
const DIGEST_REF = /^urn:factory:common:Digest:[1-9][0-9]*$/;

/** Documentation keys any node may carry beside the one keyword that defines it. */
const DOC_KEYS: ReadonlySet<string> = new Set(["description", "$comment"]);

/** How many `x-factory-param` nodes a schema holds. */
function paramCount(node: JsonObject): number {
  const own = node["x-factory-param"] !== undefined ? 1 : 0;
  return own + subschemas(node, "").reduce((n, [, child]) => n + paramCount(child), 0);
}

/** A template is a schema with a type parameter (`x-factory-param`); `x-factory-generic` instantiates it. */
export function isTemplate(schema: JsonObject): boolean {
  return paramCount(schema) > 0;
}

/** What a union node may hold beside its variants (tagged unions). */
const UNION_KEYS: ReadonlySet<string> = new Set([
  "$schema",
  "$id",
  "title",
  "description",
  "$comment",
  "examples",
  "type",
  "oneOf",
  "discriminator",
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

/** The allowed-keyword rules over one schema node and, recursively, its subschemas. */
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
    } else if (key === "patternProperties") {
      // The published form of a map has patternProperties; the authored form has one way to say it.
      report(
        "keyword-not-allowed",
        `${where} uses patternProperties`,
        "Declare a map with x-factory-map: { key: <pattern> } and additionalProperties: <value schema>",
      );
    } else if (!ALLOWED.has(key)) {
      report(
        "keyword-not-allowed",
        `${where} uses ${key}, which is outside the wire profile`,
        "Express the shape with the keywords the profile allows",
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

  // An annotation no tool reads may sit beside $ref: x-factory-digest says what the referenced Digest covers.
  if (node.$ref !== undefined && Object.keys(node).some((k) => k !== "$ref" && k !== "x-factory-digest")) {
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

  const literals: readonly unknown[] = [
    ...(node.const !== undefined ? [node.const] : []),
    ...(Array.isArray(node.enum) ? node.enum : []),
  ];
  const unsafeLiteral = literals.some((v) => typeof v === "number" && Number.isInteger(v) && !Number.isSafeInteger(v));
  const isInteger = type === "integer" || (Array.isArray(type) && type[0] === "integer");
  // A const, or a non-empty enum, that lists only safe integers (and null when nullable) is its own range.
  const pinned =
    literals.length > 0 &&
    (node.const !== undefined || (Array.isArray(node.enum) && node.enum.length > 0)) &&
    literals.every((v) => (typeof v === "number" && Number.isSafeInteger(v)) || (v === null && Array.isArray(type)));
  if (unsafeLiteral) {
    report(
      "integer-bounds",
      `${where} lists an integer outside ±(2^53−1)`,
      `Keep every const and enum integer within [${-MAX_SAFE}, ${MAX_SAFE}]`,
    );
  } else if (isInteger && !pinned) {
    const { minimum, maximum } = node;
    if (
      typeof minimum !== "number" ||
      minimum < -MAX_SAFE ||
      typeof maximum !== "number" ||
      maximum > MAX_SAFE ||
      minimum > maximum
    ) {
      report(
        "integer-bounds",
        `${where} lacks an ordered integer range within ±(2^53−1)`,
        `Set minimum and maximum within [${-MAX_SAFE}, ${MAX_SAFE}]`,
      );
    }
  }

  const isObjectType = type === "object" || (Array.isArray(type) && type[0] === "object");
  const isUnion = node.oneOf !== undefined;
  if (isMap) {
    if (!isObject(node.additionalProperties) || node.properties !== undefined) {
      report(
        "closed-objects",
        `${where} is a declared map without exactly one value schema`,
        "Give the map additionalProperties: <value schema> and no properties",
      );
    }
  } else if ((isObjectType || node.properties !== undefined) && !isUnion) {
    // An open object lets a later server add a field. Its marker stands in the place of the keyword.
    if (node.additionalProperties !== (node["x-factory-open"] === true ? undefined : false)) {
      report(
        "closed-objects",
        `${where} is an object that is neither closed nor marked open`,
        "Close the object with additionalProperties: false, mark an answer that may grow with x-factory-open alone, or declare a map with x-factory-map",
      );
    }
  } else if (node.additionalProperties !== undefined && node.additionalProperties !== false && !isMap) {
    report(
      "closed-objects",
      `${where} opens additionalProperties`,
      "Close the object with additionalProperties: false",
    );
  }

  if (typeof node.format === "string" && !FORMAT_SET.has(node.format)) {
    report(
      "format-closed",
      `${where} uses the format ${node.format}`,
      `Use one of ${FORMATS.join(", ")}, or a pattern`,
    );
  }

  if (node.format === "date-time" && node.pattern !== INSTANT_PATTERN) {
    report(
      "instant-pattern",
      `${where} is a date-time without the instant pattern, so one instant could have two spellings`,
      `Add pattern: ${INSTANT_PATTERN}, or $ref the common Instant`,
    );
  }

  const brand = node["x-factory-brand"];
  if (typeof brand === "string") {
    const shape = KERNEL_BRANDS.get(brand);
    const brandedId = node.type === "string" && node.pattern === ID_PATTERN;
    const brandedCount = node.type === "integer" && node.minimum === 0 && node.maximum === MAX_SAFE;
    if (shape === undefined) {
      report(
        "brand-pattern",
        `${where} carries the brand ${brand}, which the kernel does not export for the wire`,
        `Use one of ${[...KERNEL_BRANDS.keys()].join(", ")}, or add the brand to the kernel and to this table`,
      );
    } else if (shape === "id" && !brandedId) {
      report(
        "brand-pattern",
        `${where} carries the string brand ${brand} without type: string and the ID pattern`,
        `Add type: string and pattern: ${ID_PATTERN}`,
      );
    } else if (shape === "count" && !brandedCount) {
      report(
        "brand-pattern",
        `${where} carries the integer brand ${brand} without type: integer bounded to [0, 2^53−1]`,
        `Add type: integer, minimum: 0 and maximum: ${MAX_SAFE}`,
      );
    }
  }

  lintPlacement(node, where, report);

  for (const [label, source] of [
    ["pattern", node.pattern],
    ["x-factory-map key", isObject(node["x-factory-map"]) ? node["x-factory-map"].key : undefined],
  ] as const) {
    if (typeof source !== "string") continue;
    try {
      new RegExp(source, "u");
    } catch {
      report("pattern-invalid", `${where} has a ${label} that is not a valid regular expression`, "Fix the pattern");
    }
  }

  lintUnion(node, path, report);

  for (const [childPath, child] of subschemas(node, path)) lintNode(child, childPath, false, report);
}

/** Each annotation sits where the profile says it means something. */
function lintPlacement(
  node: JsonObject,
  where: string,
  report: (rule: string, what: string, fix: string) => void,
): void {
  const misplaced = (annotation: string, need: string): void =>
    report(
      "annotation-placement",
      `${where} has ${annotation} on a node that is not ${need}`,
      `Put ${annotation} on ${need}, or remove it`,
    );
  if (node["x-factory-set"] !== undefined && (node.type !== "array" || node.uniqueItems !== true)) {
    misplaced("x-factory-set", "an array with uniqueItems: true");
  }
  const stringEnum =
    node.type === "string" && Array.isArray(node.enum) && node.enum.every((v) => typeof v === "string");
  const fields = node.type === "object" && isObject(node.properties);
  if (node["x-factory-open"] !== undefined && !stringEnum && !fields) {
    // An open enum loses its enum in the published form, so type: string is what still constrains it.
    misplaced("x-factory-open", "type: string with a string enum, or type: object with properties");
  }
  if (node["x-factory-map"] !== undefined && node.type !== "object") {
    misplaced("x-factory-map", "type: object");
  }
  if (node["x-factory-digest"] !== undefined && (typeof node.$ref !== "string" || !DIGEST_REF.test(node.$ref))) {
    misplaced("x-factory-digest", "a $ref to urn:factory:common:Digest");
  }
  const alone = (annotation: string): boolean => Object.keys(node).every((k) => k === annotation || DOC_KEYS.has(k));
  if (node["x-factory-param"] !== undefined && !alone("x-factory-param")) {
    misplaced("x-factory-param", "a node with no other keyword than description or $comment");
  }
  if (node["x-factory-generic"] !== undefined && !alone("x-factory-generic")) {
    misplaced("x-factory-generic", "a node with no other keyword than description or $comment");
  }
}

/** A oneOf is a union of closed objects, each tagged by a distinct `variant` const. */
function lintUnion(node: JsonObject, path: string, report: (rule: string, what: string, fix: string) => void): void {
  const fix =
    'Tag each variant: a closed object with required "variant" and properties.variant.const, plus discriminator: { propertyName: variant }';
  const where = at(path);
  const { oneOf, discriminator } = node;
  if (oneOf === undefined) {
    if (discriminator !== undefined) report("tagged-unions-only", `${where} has a discriminator without oneOf`, fix);
    return;
  }
  const extra = Object.keys(node).filter((k) => !UNION_KEYS.has(k));
  if (extra.length > 0 || (node.type !== undefined && node.type !== "object")) {
    report(
      "tagged-unions-only",
      `${where} has ${extra.length > 0 ? extra.join(", ") : "a type"} beside its oneOf`,
      "Keep a union node to type: object, oneOf, discriminator and documentation; put fields in each variant",
    );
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

/**
 * Every schema a schema refers to, with its pointer: each `$ref` and each `x-factory-generic` argument
 * in its subschemas (not inside examples, const or enum values).
 */
function refs(node: JsonObject, path: string): [string, string][] {
  const generic = node["x-factory-generic"];
  const own: [string, string][] = [];
  if (typeof node.$ref === "string") own.push([path, node.$ref]);
  if (isObject(generic) && typeof generic.arg === "string") own.push([path, generic.arg]);
  return [...own, ...subschemas(node, path).flatMap(([p, child]) => refs(child, p))];
}

/** Every `x-factory-generic` in a schema's subschemas: the pointer and the template it names. */
function generics(node: JsonObject, path: string): [string, string][] {
  const generic = node["x-factory-generic"];
  const own: [string, string][] = isObject(generic) && typeof generic.of === "string" ? [[path, generic.of]] : [];
  return [...own, ...subschemas(node, path).flatMap(([p, child]) => generics(child, p))];
}

/**
 * Meta-schema, allowed-keyword rules and validity for loaded schemas. `external` holds the IDs of schemas the
 * generator derives itself (the settings catalogue), which authored schemas may refer to.
 */
export function lintSchemas(schemas: readonly Authored[], external: ReadonlySet<string> = new Set()): Finding[] {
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
  const byName = new Map<string, string>();
  for (const s of schemas) {
    const first = byName.get(s.name);
    if (first === undefined) {
      byName.set(s.name, s.file);
    } else {
      findings.push({
        check: "profile",
        rule: "name-unique",
        file: s.file,
        what: `the name ${s.name} is also used by ${first}; generated types and components are named by it`,
        fix: "Give the shape a name no other family uses",
      });
    }
  }
  const known = new Set([...ids.keys(), ...external]);
  const templates = new Map(schemas.filter((s) => isTemplate(s.schema)).map((s) => [String(s.schema.$id), s.name]));
  const templateNames = new Set(templates.values());
  for (const s of schemas) {
    if (paramCount(s.schema) > 1) {
      findings.push({
        check: "profile",
        rule: "generic-template",
        file: s.file,
        what: `the template has ${paramCount(s.schema)} x-factory-param nodes`,
        fix: "Give a template exactly one type parameter",
      });
    }
    for (const [path, of] of generics(s.schema, "")) {
      if (!templateNames.has(of)) {
        findings.push({
          check: "profile",
          rule: "generic-template",
          file: s.file,
          what: `${at(path)} instantiates ${of}, which no schema declares as a template`,
          fix: `Add the ${of} template (a schema with one x-factory-param node), or fix the name`,
        });
      }
    }
    for (const [path, ref] of refs(s.schema, "")) {
      if (templates.has(ref)) {
        findings.push({
          check: "profile",
          rule: "generic-template",
          file: s.file,
          what: `${at(path)} refers to the template ${ref} directly`,
          fix: `Instantiate it: x-factory-generic: { of: ${templates.get(ref)}, arg: <schemaId> }`,
        });
      } else if (!known.has(ref)) {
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
  findings.push(...contentFreeMachine(schemas));
  return findings;
}

/** The `profile` check: load, meta-schema, lint and validity over `<root>/schemas`. */
export function profile(root: string): readonly Finding[] {
  const loaded = loadSchemas(root);
  return [...loaded.findings, ...lintSchemas(loaded.schemas, settingsIds(root))];
}
