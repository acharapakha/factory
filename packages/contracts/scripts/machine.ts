// Lint `content-free-machine`: machine records carry only content-free identifiers,
// digests and references. A machine shape is a schema named `Machine<…>`; the lint walks everything it
// reaches (nested nodes, `$ref` targets, instantiated templates and their arguments) and everything a
// `Machine<…>` template is instantiated with, so content cannot enter through nesting, a reference or an
// envelope. Dev-only, run by the profile lint.

import type { Finding } from "./checks.ts";
import { type Authored, isObject, type JsonObject, parseId, subschemas } from "./schemas.ts";

/** Fields that only project content carries. */
const PROJECT_FIELDS: ReadonlySet<string> = new Set(["labels", "projectId"]);

/** The template that carries content. */
const CONTENT_TEMPLATE = "Content";

function isMachine(name: string): boolean {
  return /^Machine[A-Z]/.test(name);
}

function genericOf(node: JsonObject): { readonly of: string; readonly arg: string } | undefined {
  const g = node["x-factory-generic"];
  return isObject(g) && typeof g.of === "string" && typeof g.arg === "string" ? { of: g.of, arg: g.arg } : undefined;
}

/**
 * The only string patterns a machine shape may use: bounded identifiers, digests, instants and versions.
 * Each admits a fixed, short alphabet and length, so no text fits; a pattern outside this list (however
 * narrow it looks) is a finding, because a regular expression cannot be proved free of text in general.
 * Map keys use the same list.
 */
const BOUNDED_PATTERNS: ReadonlySet<string> = new Set([
  "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
  "^sha256:[0-9a-f]{64}$",
  "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
  "^[a-z][a-z0-9_]{0,63}$",
  "^[a-z][a-z0-9-]{0,63}$",
  "^[A-Za-z][A-Za-z0-9._-]{0,127}$",
  "^urn:factory:[a-z][a-z0-9-]{0,63}:[A-Z][A-Za-z0-9]{0,63}:[1-9][0-9]{0,8}$",
  "^factory\\.[a-z][a-z0-9_]{0,63}\\.[a-z][a-z0-9_]{0,63}\\.v[1-9][0-9]{0,8}$",
  "^(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})\\.(0|[1-9][0-9]{0,8})$",
]);

/** Keywords that give a node a definite shape; a node with none of them accepts any JSON value. */
const SHAPING = ["type", "$ref", "const", "enum", "oneOf", "x-factory-generic", "x-factory-param"] as const;

/** How a node can carry free text, or undefined. */
function freeText(node: JsonObject): string | undefined {
  if (SHAPING.every((k) => node[k] === undefined)) return "has no type, so it accepts any JSON value";
  const map = node["x-factory-map"];
  if (isObject(map) && typeof map.key === "string" && !BOUNDED_PATTERNS.has(map.key)) {
    return `has map keys with the pattern ${map.key}, which is not a bounded identifier pattern`;
  }
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if (types.includes("array") && node.items === undefined) return "is an array with no item schema";
  if (!types.includes("string")) return undefined;
  if (node["x-factory-open"] === true) return "is an open enum, which accepts any string on the wire";
  if (node.const !== undefined || node.enum !== undefined) return undefined;
  if (typeof node.pattern === "string") {
    return BOUNDED_PATTERNS.has(node.pattern)
      ? undefined
      : `has the pattern ${node.pattern}, which is not a bounded identifier pattern`;
  }
  if (node.format === "uuid") return undefined;
  return "is a string with no bounded identifier pattern, enum, const or uuid format, so it can carry text";
}

/** What makes a node carry content, or undefined. */
function contentAt(node: JsonObject): string | undefined {
  const generic = genericOf(node);
  if (generic?.of === CONTENT_TEMPLATE) return "instantiates the Content envelope";
  const text = freeText(node);
  if (text !== undefined) return text;
  if (isObject(node.properties)) {
    const found = Object.keys(node.properties).filter((k) => PROJECT_FIELDS.has(k));
    if (found.length > 0) return `has the project-content field ${found.join(", ")}`;
  }
  return undefined;
}

export function contentFreeMachine(schemas: readonly Authored[]): Finding[] {
  const byId = new Map(schemas.map((s) => [String(s.schema.$id), s]));
  const byName = new Map(schemas.map((s) => [s.name, s]));
  const findings: Finding[] = [];

  /** Walks a root's closure; reports each offending node once, named by the chain that reaches it. */
  const check = (root: Authored, start: JsonObject, label: string): void => {
    const seen = new Set<string>();
    const reported = new Set<string>();
    const walk = (node: JsonObject, where: string): void => {
      const what = contentAt(node);
      if (what !== undefined && !reported.has(where)) {
        reported.add(where);
        findings.push({
          check: "profile",
          rule: "content-free-machine",
          file: root.file,
          what: `${where} ${what}; a machine record carries only content-free identifiers, digests and references`,
          fix: "Carry a content-free identifier or digest instead, and keep the content in a project record",
        });
      }
      const generic = genericOf(node);
      const targets: Authored[] = [];
      if (typeof node.$ref === "string") {
        const t = byId.get(node.$ref);
        if (t !== undefined) targets.push(t);
      }
      if (generic !== undefined && generic.of !== CONTENT_TEMPLATE) {
        const template = byName.get(generic.of);
        const arg = byId.get(generic.arg);
        if (template !== undefined) targets.push(template);
        if (arg !== undefined) targets.push(arg);
      }
      for (const t of targets) {
        const id = String(t.schema.$id);
        if (seen.has(id)) continue;
        seen.add(id);
        walk(t.schema, `${where} → ${parseId(id)?.name ?? id}`);
      }
      for (const [path, child] of subschemas(node, "")) walk(child, `${where}${path}`);
    };
    seen.add(String(root.schema.$id));
    walk(start, label);
  };

  for (const s of schemas) {
    if (isMachine(s.name)) check(s, s.schema, s.name);
    // A machine template's argument becomes part of a machine record wherever it is instantiated.
    const instances = (node: JsonObject, path: string): void => {
      const generic = genericOf(node);
      const arg = generic === undefined ? undefined : byId.get(generic.arg);
      if (generic !== undefined && isMachine(generic.of) && arg !== undefined && !isMachine(s.name)) {
        check(s, { $ref: generic.arg }, `${s.name}${path} (${generic.of} argument)`);
      }
      for (const [p, child] of subschemas(node, path)) instances(child, p);
    };
    instances(s.schema, "");
  }
  return findings;
}
