// The `fixtures` check: every schema's valid fixtures pass its validator and the
// cross-field rules, and every invalid fixture is rejected by exactly the one check it names, so a
// negative fixture proves its rule alone. Dev-only.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import formats from "../src/formats.ts";
import { checkRules, RULES } from "../src/rules.ts";
import type { Finding } from "./checks.ts";
import { expand, lintedSchemas, validatorAjv } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type Json } from "./schemas.ts";

/** What rejects an invalid fixture: its schema, or one named cross-field rule. */
const REJECTORS: ReadonlySet<string> = new Set(["schema", ...RULES]);

const KINDS = ["valid", "invalid"] as const;

function finding(rule: string, file: string, what: string, fix: string): Finding {
  return { check: "fixtures", rule, file, what, fix };
}

/** The visible entries of a folder, sorted; dotfiles are not fixtures. */
function entries(dir: string): string[] {
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => !n.startsWith("."))
        .sort()
    : [];
}

/** The visible subfolders of a folder; anything else there is reported, not skipped. */
function folders(dir: string, rel: string, out: Finding[]): string[] {
  return entries(dir).filter((n) => {
    if (statSync(join(dir, n)).isDirectory()) return true;
    out.push(
      finding("malformed", `${rel}/${n}`, "only folders belong here", "Use fixtures/<valid|invalid>/<family>/<Name>/"),
    );
    return false;
  });
}

/** One fixture file: `{ value, projectId?, rejectedBy? }`. */
interface Fixture {
  readonly value: Json;
  readonly projectId: string | undefined;
  readonly rejectedBy: string | undefined;
}

function readFixture(path: string): Fixture | string {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    return `it is not JSON: ${e instanceof Error ? e.message : String(e)}`;
  }
  const parsed = isJson(raw) ? raw : null;
  if (!isObject(parsed) || !("value" in parsed)) return "it is not an object with a value";
  const extra = Object.keys(parsed).filter((k) => k !== "value" && k !== "projectId" && k !== "rejectedBy");
  if (extra.length > 0) return `it has ${extra.join(", ")} beside value, projectId and rejectedBy`;
  const { value, projectId, rejectedBy } = parsed;
  if (projectId !== undefined && typeof projectId !== "string") return "its projectId is not a string";
  if (rejectedBy !== undefined && (typeof rejectedBy !== "string" || !REJECTORS.has(rejectedBy))) {
    return `its rejectedBy is not one of ${[...REJECTORS].join(", ")}`;
  }
  return { value, projectId, rejectedBy };
}

/** One valid fixture entry, ready for baseline snapshots and directional compatibility runs. */
export interface ValidFixture {
  readonly name: string;
  readonly value: Json;
  readonly projectId?: string;
}

/** Loads every well-formed valid fixture under `fixtures/valid/<family>/<Name>/*.json`, keyed by schema ID. */
export function loadValidFixtures(
  root: string,
  schemas: readonly Authored[],
): ReadonlyMap<string, readonly ValidFixture[]> {
  const byKey = new Map(schemas.map((s) => [`${s.family}/${s.name}`, String(s.schema.$id)]));
  const out = new Map<string, ValidFixture[]>();
  const base = join(root, "fixtures", "valid");
  const ignored: Finding[] = [];
  for (const family of folders(base, "fixtures/valid", ignored)) {
    for (const name of folders(join(base, family), `fixtures/valid/${family}`, ignored)) {
      const id = byKey.get(`${family}/${name}`);
      if (id === undefined) continue;
      const list: ValidFixture[] = [];
      for (const file of entries(join(base, family, name))) {
        if (!file.endsWith(".json")) continue;
        const fixture = readFixture(join(base, family, name, file));
        if (typeof fixture === "string" || fixture.rejectedBy !== undefined) continue;
        list.push({
          name: file.slice(0, -5),
          value: fixture.value,
          ...(fixture.projectId !== undefined ? { projectId: fixture.projectId } : {}),
        });
      }
      if (list.length > 0) out.set(id, list);
    }
  }
  return out;
}

export function fixtures(root: string): readonly Finding[] {
  const { schemas } = lintedSchemas(root);
  if (schemas === undefined) {
    return [
      finding(
        "blocked",
        "schemas",
        "fixtures cannot run while the profile has findings",
        "Fix the profile findings first",
      ),
    ];
  }
  // These validators run only for the fixture check, so prioritize compile time.
  const ajv = validatorAjv(expand(schemas), { formats, code: { optimize: false } });
  const named = new Map(schemas.filter((s) => !isTemplate(s.schema)).map((s) => [`${s.family}/${s.name}`, s]));
  const out: Finding[] = [];
  const covered = new Set<string>();

  for (const kind of KINDS) {
    const base = join(root, "fixtures", kind);
    for (const family of folders(base, `fixtures/${kind}`, out)) {
      for (const name of folders(join(base, family), `fixtures/${kind}/${family}`, out)) {
        const key = `${family}/${name}`;
        const dir = `fixtures/${kind}/${key}`;
        const schema = named.get(key);
        if (schema === undefined) {
          out.push(
            finding(
              "unknown-schema",
              dir,
              `no schema schemas/${key}.schema.yaml (templates have no fixtures of their own)`,
              "Name the folder <family>/<Name> after an authored schema",
            ),
          );
          continue;
        }
        const schemaId = String(schema.schema.$id);
        const validate = ajv.getSchema(schemaId);
        if (validate === undefined) throw new Error(`Ajv lost ${schemaId}`);
        for (const file of entries(join(base, family, name))) {
          const rel = `${dir}/${file}`;
          const fixture = file.endsWith(".json")
            ? readFixture(join(base, family, name, file))
            : "it is not a .json file";
          if (typeof fixture === "string") {
            out.push(finding("malformed", rel, fixture, 'Write { "value": …, "projectId"?: …, "rejectedBy"?: … }'));
            continue;
          }
          const ruleContext = {
            ...(fixture.projectId === undefined ? {} : { projectId: fixture.projectId }),
            schemaId,
          };
          const rejected = [
            ...(validate(fixture.value) ? [] : ["schema"]),
            ...new Set(checkRules(fixture.value, ruleContext).map((v) => v.rule)),
          ];
          const schemaError = validate.errors?.[0];
          const why =
            schemaError === undefined || schemaError === null
              ? ""
              : ` (schema: ${schemaError.instancePath || "/"} ${schemaError.message ?? ""})`;
          if (kind === "valid") {
            covered.add(key);
            if (fixture.rejectedBy !== undefined) {
              out.push(finding("malformed", rel, "a valid fixture names rejectedBy", "Move it to fixtures/invalid"));
            } else if (rejected.length > 0) {
              out.push(
                finding(
                  "valid-rejected",
                  rel,
                  `rejected by ${rejected.join(", ")}${why}`,
                  "Fix the fixture or the schema",
                ),
              );
            }
          } else if (fixture.rejectedBy === undefined) {
            out.push(
              finding(
                "malformed",
                rel,
                "an invalid fixture does not name rejectedBy",
                "Name the check that rejects it",
              ),
            );
          } else if (rejected.length !== 1 || rejected[0] !== fixture.rejectedBy) {
            out.push(
              finding(
                "invalid-not-alone",
                rel,
                `expected rejection by ${fixture.rejectedBy} alone, got ${rejected.length === 0 ? "none" : rejected.join(", ")}${why}`,
                "Make the fixture break exactly the one check it names",
              ),
            );
          }
        }
      }
    }
  }
  for (const [key, schema] of [...named].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!covered.has(key)) {
      out.push(
        finding("missing", schema.file, "the schema has no valid fixture", `Add fixtures/valid/${key}/<case>.json`),
      );
    }
  }
  return out;
}
