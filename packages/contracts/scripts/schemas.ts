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
  for (const family of readdirSync(dir).sort()) {
    const familyDir = join(dir, family);
    const entries = readdirSync(familyDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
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
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        findings.push(finding("parse", file, "the file is not a YAML mapping", "Write the schema as one mapping"));
        continue;
      }
      schemas.push({ file, family, name: m[1] ?? "", schema: parsed as JsonObject });
    }
  }
  return { schemas, findings };
}
