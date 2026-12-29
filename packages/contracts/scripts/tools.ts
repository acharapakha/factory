// The MCP tool catalogue: loads mcp/tools.yaml, lints each entry (its schema, the cross-field tool rules, unique
// names, resolvable input and output schemas), and builds documents/mcp-catalogue.v1.json from the entries a
// gateway may serve. Dev-only.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDocument } from "yaml";
import formats from "../src/formats.ts";
import { checkRules } from "../src/rules.ts";
import { authorityFields } from "./authority.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, type DocumentSource } from "./documents.ts";
import { expand, lintedSchemas, validatorAjv } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { isJson, isObject, type JsonObject } from "./schemas.ts";

export const TOOLS_FILE = "mcp/tools.yaml";
export const CATALOGUE_FILE = `${DOCUMENTS}/mcp-catalogue.v1.json`;

const CHECK = "tools";
const ENTRY = "urn:factory:tools:ToolCatalogueEntry:1";

function finding(rule: string, what: string, fix: string, file: string = TOOLS_FILE): Finding {
  return { check: CHECK, rule, file, what, fix };
}

/** One tools.yaml entry: a catalogue entry (outageSafe filled in) and whether its shapes are still pending. */
interface Tool {
  readonly entry: JsonObject;
  readonly pending: boolean;
}

/** The entries of tools.yaml, or the findings that stop it from loading. */
export function loadTools(root: string): Tool[] | Finding {
  const doc = parseDocument(readFileSync(join(root, TOOLS_FILE), "utf8"), { uniqueKeys: true, prettyErrors: false });
  const error = doc.errors[0];
  if (error !== undefined) {
    return finding("parse", `the YAML does not parse: ${error.message.split("\n")[0] ?? ""}`, "Fix the YAML");
  }
  const parsed: unknown = doc.toJS();
  const malformed = (what: string): Finding =>
    finding("malformed", what, 'Write { tools: [<catalogue entry with optional "pending: true">] }');
  if (!isJson(parsed) || !isObject(parsed) || Object.keys(parsed).join() !== "tools") {
    return malformed("the file is not a mapping with only a tools list");
  }
  const { tools } = parsed;
  if (!Array.isArray(tools) || tools.length === 0) return malformed("tools is not a non-empty list");
  const out: Tool[] = [];
  for (const [i, item] of tools.entries()) {
    if (!isObject(item)) return malformed(`entry ${i} is not a mapping`);
    const { pending = false, ...entry } = item;
    if (typeof pending !== "boolean") return malformed(`entry ${i} has a pending that is not true or false`);
    out.push({ entry: "outageSafe" in entry ? entry : { ...entry, outageSafe: false }, pending });
  }
  return out;
}

const nameOf = (entry: JsonObject, i: number): string => (typeof entry.name === "string" ? entry.name : `entry ${i}`);

/**
 * Findings for each entry: its schema, the tool rules and a repeated name; for a served entry, input and output
 * schemas that exist and an input free of authority fields; for a pending entry, that it cannot be served yet.
 */
function lintTools(tools: readonly Tool[], schemas: Parameters<typeof expand>[0]): Finding[] {
  const expanded = expand(schemas);
  const validate = validatorAjv(expanded, { formats }).getSchema(ENTRY);
  if (validate === undefined) throw new Error(`no schema ${ENTRY}`);
  const published = new Map(expanded.map((s) => [String(s.schema.$id), s.schema]));
  const authored = new Set(schemas.filter((s) => !isTemplate(s.schema)).map((s) => String(s.schema.$id)));
  const seen = new Set<string>();
  return tools.flatMap(({ entry, pending }, i): Finding[] => {
    const name = nameOf(entry, i);
    if (!validate(entry)) {
      const e = validate.errors?.[0];
      return [
        finding(
          "schema",
          `${name} is not a catalogue entry (${e?.instancePath || "/"} ${e?.message ?? ""})`,
          `Fix the entry to match ${ENTRY}`,
        ),
      ];
    }
    const out: Finding[] = checkRules(entry).map((v) =>
      finding(v.rule, `${name}: ${v.what}`, "Fix the entry; the rule is stated in the ToolCatalogueEntry schema"),
    );
    if (seen.has(name)) out.push(finding("duplicate-tool", `${name} is listed twice`, "List each tool once"));
    seen.add(name);
    const missing = [entry.inputSchemaId, entry.outputSchemaId].filter((id) => !authored.has(String(id)));
    const inputId = String(entry.inputSchemaId);
    let shapes = published;
    const input = published.get(inputId);
    // This property is passed as JSON to the owner's command, with no role in factory admission.
    if (name === "own_tool" && inputId === "urn:factory:tools:OwnToolInput:1" && isObject(input?.properties)) {
      shapes = new Map(published).set(inputId, {
        ...input,
        properties: { ...input.properties, input: { type: "object", additionalProperties: false } },
      });
    }
    const authority = missing.length === 0 ? authorityFields(shapes, inputId) : [];
    if (pending) {
      if (missing.length === 0 && authority.length === 0) {
        out.push(
          finding(
            "pending-resolved",
            `${name} is pending, but its schemas exist and its input holds no authority field`,
            'Remove "pending: true" so the catalogue serves it',
          ),
        );
      }
    } else if (missing.length > 0) {
      out.push(
        finding(
          "unknown-schema",
          `${name} names ${missing.join(" and ")}, which is not an authored schema`,
          'Name authored schemas, or mark the entry "pending: true" until they exist',
        ),
      );
    } else if (authority.length > 0) {
      out.push(
        finding(
          "input-authority",
          `${name}'s input accepts ${authority.join(", ")}, which the host must supply`,
          'Use an input shape without those fields, or mark the entry "pending: true" until one exists',
        ),
      );
    }
    return out;
  });
}

/** The catalogue's findings and, when it has none, the generated catalogue keyed by its path. */
export function buildTools(
  root: string,
  input?: ReturnType<typeof lintedSchemas>,
): {
  readonly findings: readonly Finding[];
  readonly documents: ReadonlyMap<string, string>;
} {
  const none = { findings: [], documents: new Map<string, string>() };
  const tools = loadTools(root);
  if (!Array.isArray(tools)) return { ...none, findings: [tools] };
  const { schemas } = input ?? lintedSchemas(root);
  if (schemas === undefined) {
    return {
      ...none,
      findings: [
        finding(
          "blocked",
          "the tools check cannot run while the profile or settings check has findings",
          "Fix those first",
          "schemas",
        ),
      ],
    };
  }
  const findings = lintTools(tools, schemas);
  if (findings.length > 0) return { ...none, findings };
  const served = tools
    .filter((t) => !t.pending)
    .map((t) => t.entry)
    .sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1));
  const catalogue = { major: 1, tools: served };
  return { findings: [], documents: new Map([[CATALOGUE_FILE, JSON.stringify(catalogue)]]) };
}

/** The catalogue the MCP tool catalogue document is built from. */
export const TOOLS_DOCUMENTS: DocumentSource = { source: TOOLS_FILE, build: buildTools };

/**
 * The `tools` check: the catalogue lint. A package with schemas must have its tool catalogue, so deleting it
 * (with or without the generated catalogue) fails; the generated catalogue's freshness is the `freshness` check's.
 */
export function toolsCheck(root: string, input?: ReturnType<typeof lintedSchemas>): readonly Finding[] {
  if (!existsSync(join(root, TOOLS_FILE))) {
    if (!existsSync(join(root, "schemas"))) return [];
    return [
      finding(
        "missing",
        "the package has schemas but no tool catalogue",
        `Restore ${TOOLS_FILE}; the MCP catalogue is built from it`,
      ),
    ];
  }
  return buildTools(root, input).findings;
}
