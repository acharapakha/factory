// Loads authored schemas: schemas/<family>/<Name>.schema.yaml, one shape per file (spec §7.1, §8.3 step 1).
// Dev-only: used by the gate and the generator, never exported.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { Finding } from "./checks.ts";

/** A JSON value as parsed from YAML's core schema. */
export type Json = null | boolean | number | string | readonly Json[] | JsonObject;
export interface JsonObject {
  readonly [key: string]: Json;
}

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A parsed YAML value that is plain JSON: YAML's `.nan` and `.inf` are not. */
function isJson(value: unknown): value is Json {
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
}

/** `urn:factory:<family>:<Name>:<major>` (spec §10.1). */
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
      let parsed: unknown;
      try {
        parsed = parse(readFileSync(join(familyDir, entry.name), "utf8"), { uniqueKeys: true, prettyErrors: false });
      } catch (e) {
        const message = (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";
        findings.push(finding("parse", file, `the YAML does not parse: ${message}`, "Fix the YAML"));
        continue;
      }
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
