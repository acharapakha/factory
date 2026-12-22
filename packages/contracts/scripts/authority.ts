// What a boundary input may not carry, and how closed a published shape is: shared by the MCP tool catalogue
// (`input-authority`) and the activity I/O shapes. Dev-only.

import { isObject, type JsonObject, mapSchema } from "./schemas.ts";

/**
 * Fields that carry authority. The host derives them from the session (who calls, in which project, under
 * which fence, with which labels and approvals); an input that holds one would let the caller choose it.
 */
export const AUTHORITY: ReadonlySet<string> = new Set([
  "actor",
  "actorRef",
  "projectId",
  "generation",
  "fence",
  "labels",
  "approvalRef",
  "approvalId",
  "approvals",
]);

/** Published schemas by $id: the expanded form, so maps are patternProperties and generics are instances. */
export type Published = ReadonlyMap<string, JsonObject>;

/**
 * Whether a schema node itself can hold an object with any members: it says so, or it constrains nothing that
 * would rule one out. A tagged union is as closed as its branches, which the walk visits.
 */
function admitsObject(node: JsonObject): boolean {
  if (node.oneOf !== undefined) return false;
  const type = node.type;
  if (type === "object" || (Array.isArray(type) && type.includes("object"))) return true;
  if (type !== undefined) return false;
  return node.$ref === undefined && node.const === undefined && node.enum === undefined;
}

/** Whether a schema node can hold an array: it says so. (An untyped node is already an open object.) */
function admitsArray(node: JsonObject): boolean {
  const type = node.type;
  return type === "array" || (Array.isArray(type) && type.includes("array"));
}

/** Calls `fn` on every node of the schema `id` and of every schema it refers to, once each. */
function walk(published: Published, id: string, fn: (node: JsonObject, where: string) => void): void {
  const seen = new Set<string>();
  const visit = (schemaId: string): void => {
    const schema = published.get(schemaId);
    if (schema === undefined || seen.has(schemaId)) return;
    seen.add(schemaId);
    const where = String(schema.title);
    mapSchema(schema, (node) => {
      fn(node, where);
      if (typeof node.$ref === "string") visit(node.$ref);
      return node;
    });
  };
  visit(id);
}

/**
 * The authority fields the schema `id` admits anywhere inside it, through its references: by name in
 * `properties` (unless `byName` is false, for a shape whose design declares some of them), by a
 * `patternProperties` pattern that matches the name, by an object node that is not closed
 * (`additionalProperties` other than false), which admits every name, or by an array without an item schema,
 * which admits such an object. Items are walked like any node, so open items count too. Fails closed: anything that could carry
 * the field counts.
 */
export function authorityFields(published: Published, id: string, options: { byName?: boolean } = {}): string[] {
  const byName = options.byName ?? true;
  const out = new Set<string>();
  walk(published, id, (node, where) => {
    if (byName) {
      for (const field of Object.keys(isObject(node.properties) ? node.properties : {})) {
        if (AUTHORITY.has(field)) out.add(`${where}.${field}`);
      }
    }
    for (const pattern of Object.keys(isObject(node.patternProperties) ? node.patternProperties : {})) {
      for (const field of AUTHORITY) {
        if (new RegExp(pattern, "u").test(field)) out.add(`${where}.${field} (by the pattern ${pattern})`);
      }
    }
    if (admitsObject(node) && node.additionalProperties !== false) out.add(`${where}: an open object`);
    if (admitsArray(node) && node.items === undefined) out.add(`${where}: an array without items`);
  });
  return [...out].sort();
}

const GENERIC = /^urn:factory:[a-z][a-z0-9-]*:([A-Z][A-Za-z0-9]*)Of([A-Z][A-Za-z0-9]*):[1-9][0-9]*$/;

/**
 * Where the schema `id`, through its references, admits an arbitrary value: a node with no type, reference,
 * const, enum or union; an array with no item schema; an object whose `additionalProperties` is not false; or
 * an instance of a template whose `schemaId` is not pinned to the schema its argument names.
 */
export function closureGaps(published: Published, id: string): string[] {
  const out = new Set<string>();
  const titled = new Map([...published.values()].map((s) => [String(s.title), String(s.$id)]));
  walk(published, id, (node, where) => {
    if (!["type", "$ref", "const", "enum", "oneOf"].some((k) => node[k] !== undefined)) out.add(`${where}: untyped`);
    if (node.type === "array" && node.items === undefined) out.add(`${where}: an array without items`);
    const open = node.additionalProperties !== undefined && node.additionalProperties !== false;
    if (open || (admitsObject(node) && node.additionalProperties === undefined)) out.add(`${where}: an open object`);
    const ref = typeof node.$ref === "string" ? GENERIC.exec(node.$ref) : null;
    if (ref !== null) {
      const instance = published.get(String(node.$ref));
      const props = instance !== undefined && isObject(instance.properties) ? instance.properties : {};
      const schemaId = isObject(props.schemaId) ? props.schemaId.const : undefined;
      const argument = titled.get(String(ref[2]));
      if (argument === undefined || schemaId !== argument) {
        out.add(`${where}: ${String(node.$ref)} pins schemaId ${String(schemaId)}, not its argument's ${argument}`);
      }
    }
  });
  return [...out].sort();
}
