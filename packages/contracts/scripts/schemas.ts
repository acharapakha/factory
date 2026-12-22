// Loads authored schemas: schemas/<family>/<Name>.schema.yaml, one shape per file (the package layout; the generator's load step).
// Dev-only: used by the gate and the generator, never exported.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument, visit } from "yaml";
import type { Finding } from "./checks.ts";

/** A JSON value as parsed from YAML's core schema. */
export type Json = null | boolean | number | string | readonly Json[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: Json;
}

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The subschemas of a schema node, with their JSON pointers: only the keyword positions the profile
 * allows to hold schemas. Literal data (const, enum, examples) and property names are never walked.
 * The lint, expand, bundle and the type pre-pass all traverse through this one definition.
 */
export function subschemas(node: JsonObject, path: string): [string, JsonObject][] {
  const all: [string, Json | undefined][] = [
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
  return all.filter((entry): entry is [string, JsonObject] => isObject(entry[1]));
}

/** Rewrites a schema: `fn` sees each schema node (the same positions as `subschemas`) before its children. */
export function mapSchema(node: JsonObject, fn: (node: JsonObject) => JsonObject): JsonObject {
  const n = fn(node);
  const sub = (v: Json): Json => (isObject(v) ? mapSchema(v, fn) : v);
  const dict = (v: Json | undefined): Json | undefined =>
    isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, child]) => [k, sub(child)])) : v;
  const out: Record<string, Json> = { ...n };
  const set = (key: string, value: Json | undefined): void => {
    if (value !== undefined) out[key] = value;
  };
  set("properties", dict(n.properties));
  set("patternProperties", dict(n.patternProperties));
  set("additionalProperties", n.additionalProperties === undefined ? undefined : sub(n.additionalProperties));
  set("items", n.items === undefined ? undefined : sub(n.items));
  set("oneOf", Array.isArray(n.oneOf) ? n.oneOf.map(sub) : n.oneOf);
  return out;
}

/** A parsed YAML value that is plain JSON: YAML's `.nan` and `.inf` are not. */
export function isJson(value: unknown): value is Json {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  if (typeof value !== "object") return false;
  return Object.values(value).every(isJson);
}

/** One authored schema file, parsed. */
export interface Authored {
  /** Path relative to the package root. */
  readonly file: string;
  readonly family: string;
  readonly name: string;
  readonly schema: JsonObject;
  /**
   * The TypeScript module for a schema the generator derives itself (the settings catalogue), already in
   * its published form: such a schema skips the profile lint and json-schema-to-typescript.
   */
  readonly ts?: string;
  /** The validator module (generated/validators/<module>.js) when it is not the family's own. */
  readonly module?: string;
}

/** `urn:factory:<family>:<Name>:<major>`: the schema ID form. */
export interface SchemaId {
  readonly family: string;
  readonly name: string;
  readonly major: number;
}

const URN = /^urn:factory:([a-z][a-z0-9-]*):([A-Z][A-Za-z0-9]*):([1-9][0-9]*)$/;

export function parseId(id: string): SchemaId | undefined {
  const m = URN.exec(id);
  if (m === null) return undefined;
  const [, family = "", name = "", major = ""] = m;
  return { family, name, major: Number(major) };
}

const FILE = /^([A-Z][A-Za-z0-9]*)\.schema\.yaml$/;
const FAMILY = /^[a-z][a-z0-9-]*$/;

function finding(rule: string, file: string, what: string, fix: string): Finding {
  return { check: "profile", rule, file, what, fix };
}

/** Reads every authored file under `<root>/schemas`. Files that cannot be read as one schema are findings. */
export function loadSchemas(root: string): {
  readonly schemas: readonly Authored[];
  readonly findings: readonly Finding[];
} {
  const dir = join(root, "schemas");
  const schemas: Authored[] = [];
  const findings: Finding[] = [];
  if (!existsSync(dir)) return { schemas, findings };
  // Dotfiles (.DS_Store and the like) are not authored content and are skipped.
  const visible = <E extends { readonly name: string }>(names: readonly E[]): E[] =>
    names.filter((e) => !e.name.startsWith(".")).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const familyEntry of visible(readdirSync(dir, { withFileTypes: true }))) {
    const family = familyEntry.name;
    const familyDir = join(dir, family);
    if (!familyEntry.isDirectory()) {
      findings.push(
        finding(
          "file-name",
          `schemas/${family}`,
          "schemas/ holds only family folders",
          "Move the file into a family folder",
        ),
      );
      continue;
    }
    for (const entry of visible(readdirSync(familyDir, { withFileTypes: true }))) {
      const file = `schemas/${family}/${entry.name}`;
      const m = FILE.exec(entry.name);
      if (!FAMILY.test(family) || !entry.isFile() || m === null) {
        findings.push(
          finding(
            "file-name",
            file,
            "an authored schema must be a file schemas/<family>/<Name>.schema.yaml",
            "Use a lower-case family folder and a PascalCase file name ending in .schema.yaml",
          ),
        );
        continue;
      }
      const doc = parseDocument(readFileSync(join(familyDir, entry.name), "utf8"), {
        uniqueKeys: true,
        prettyErrors: false,
      });
      const error = doc.errors[0];
      if (error !== undefined) {
        const message = error.message.split("\n")[0] ?? "";
        findings.push(finding("parse", file, `the YAML does not parse: ${message}`, "Fix the YAML"));
        continue;
      }
      // Aliases can build cycles and share nodes; a schema file spells every value out.
      let aliased = false;
      visit(doc, {
        Alias() {
          aliased = true;
          return visit.BREAK;
        },
      });
      if (aliased) {
        findings.push(finding("parse", file, "the YAML uses an alias (*name)", "Write the value out in full"));
        continue;
      }
      const parsed: unknown = doc.toJS();
      if (!isJson(parsed) || !isObject(parsed)) {
        findings.push(
          finding(
            "parse",
            file,
            "the file is not one YAML mapping of plain JSON values",
            "Write the schema as one mapping, without .nan or .inf",
          ),
        );
        continue;
      }
      schemas.push({ file, family, name: m[1] ?? "", schema: parsed });
    }
  }
  return { schemas, findings };
}
