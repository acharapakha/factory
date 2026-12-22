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
 * Strings a pattern must refuse to count as content-free: text with a space, a line break, and a token
 * longer than an identifier (an unbounded token can encode any text). A heuristic, not a proof: a
 * pattern that passes still gets review.
 */
const TEXT_PROBES = ["free text", "line\nbreak", "x".repeat(257)];

function admitsText(pattern: string): boolean {
  try {
    const re = new RegExp(pattern, "u");
    return TEXT_PROBES.some((probe) => re.test(probe));
  } catch {
    return true;
  }
}

/** Keywords that give a node a definite shape; a node with none of them accepts any JSON value. */
const SHAPING = ["type", "$ref", "const", "enum", "oneOf", "x-factory-generic", "x-factory-param"] as const;

/** How a node can carry free text, or undefined. */
function freeText(node: JsonObject): string | undefined {
  if (SHAPING.every((k) => node[k] === undefined)) return "has no type, so it accepts any JSON value";
  const map = node["x-factory-map"];
  if (isObject(map) && typeof map.key === "string" && admitsText(map.key)) {
    return "has map keys whose pattern admits free text or an unbounded token";
  }
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if (!types.includes("string")) return undefined;
  if (node["x-factory-open"] === true) return "is an open enum, which accepts any string on the wire";
  if (node.const !== undefined || node.enum !== undefined) return undefined;
  if (node.format === "uri") return "is a URI, which can carry percent-encoded text";
  if (typeof node.pattern === "string") {
    return admitsText(node.pattern) ? "has a pattern that admits free text or an unbounded token" : undefined;
  }
  return node.format === undefined
    ? "is a string with no pattern, enum, const or format, so it can carry any text"
    : undefined;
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
