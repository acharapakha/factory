import { isDeepStrictEqual } from "node:util";
import type { OpenApiDocument } from "./baseline.ts";
import { isObject, type Json, type JsonObject } from "./schemas.ts";

const entries = (value: Json | undefined) => (isObject(value) ? Object.entries(value) : []);
const list = (value: Json | undefined): readonly Json[] => (Array.isArray(value) ? value : []);
const get = (value: Json | undefined, key: string) =>
  isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const escapeKey = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");

export function httpShapes(doc: OpenApiDocument) {
  const shapes = new Map<string, { schema: JsonObject; input: boolean }>();
  const media = (path: string, value: Json | undefined, input: boolean) => {
    for (const [type, body] of entries(get(value, "content"))) {
      const schema = get(body, "schema");
      if (isObject(schema) && /^application\/(?:[^/]+\+)?json$/.test(type))
        shapes.set(`${path} ${type}`, { schema, input });
    }
  };
  for (const [path, methods] of entries(doc.paths)) {
    for (const [method, op] of entries(methods)) {
      if (!isObject(op) || !isObject(op.responses) || op["x-factory-lifecycle"] === "draft") continue;
      const label = `${method.toUpperCase()} ${path}`;
      media(`${label} request`, op.requestBody, true);
      for (const parameter of [...list(get(methods, "parameters")), ...list(op.parameters)]) {
        const schema = get(parameter, "schema");
        if (isObject(schema))
          shapes.set(`${label} parameter ${get(parameter, "in")}/${get(parameter, "name")}`, { schema, input: true });
      }
      for (const [status, response] of entries(op.responses)) media(`${label} ${status}`, response, false);
      const result = op["x-factory-result"];
      if (isObject(result)) shapes.set(`${label} result`, { schema: result, input: false });
    }
  }
  return shapes;
}

interface Node {
  readonly schema: JsonObject;
  readonly root: JsonObject;
}

export interface ShapeSide {
  readonly ids: ReadonlyMap<string, JsonObject>;
  readonly document?: OpenApiDocument;
  readonly onRef?: (ref: string) => void;
}

const COMPONENT = "#/components/schemas/";
function dereference(ref: string, { root }: Node, side: ShapeSide): Node | undefined {
  const [id = "", fragment] = ref.split("#", 2);
  const target = id ? side.ids.get(id) : ref.startsWith(COMPONENT) ? side.document : root;
  if (!target) return;
  const keys = fragment?.startsWith("/")
    ? decodeURIComponent(fragment.slice(1))
        .split("/")
        .map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"))
    : [];
  const schema = keys.reduce<Json | undefined>(
    (value, key) => (Array.isArray(value) ? value[Number(key)] : get(value, key)),
    target,
  );
  if (isObject(schema)) return { schema, root: id ? target : root };
}

const node = (schema: JsonObject, side: ShapeSide): Node => ({ schema, root: side.document ?? schema });
const unconstrained: JsonObject = {};
const withSchema = (parent: Node, schema: JsonObject): Node => ({ ...parent, schema });

// References and allOf constrain the same instance location. Keep every contributor,
// including the siblings of a reference, and retain its scope for local pointers.
function conjuncts(nodes: readonly Node[], side: ShapeSide, seen = new Set<JsonObject>()): Node[] {
  return nodes.flatMap((n) => {
    if (seen.has(n.schema)) return [];
    seen.add(n.schema);
    const ref = n.schema.$ref;
    if (typeof ref === "string") side.onRef?.(ref);
    const target = typeof ref === "string" ? dereference(ref, n, side) : undefined;
    const all = list(n.schema.allOf)
      .filter(isObject)
      .map((child) => withSchema(n, child));
    return [n, ...conjuncts(target ? [target, ...all] : all, side, seen)];
  });
}

function children(nodes: readonly Node[], side: ShapeSide) {
  const out = new Map<string, Node[]>();
  for (const n of nodes) {
    const { schema } = n;
    const put = (path: string, child: Json | undefined) => {
      if (child === true) child = unconstrained;
      if (isObject(child)) out.set(path, [...(out.get(path) ?? []), withSchema(n, child)]);
    };
    for (const key of ["properties", "patternProperties", "dependentSchemas"])
      for (const [name, child] of entries(schema[key])) put(`/${key}/${escapeKey(name)}`, child);
    for (const key of [
      "items",
      "additionalProperties",
      "unevaluatedProperties",
      "unevaluatedItems",
      "contains",
      "propertyNames",
      "if",
      "then",
      "else",
      "not",
    ])
      put(`/${key}`, schema[key]);
    const tag = get(schema.discriminator, "propertyName") ?? "variant";
    for (const key of ["oneOf", "anyOf", "prefixItems"]) {
      for (const [i, child] of list(schema[key]).entries()) {
        const tagged =
          key !== "prefixItems" && typeof tag === "string" && isObject(child)
            ? conjuncts([withSchema(n, child)], side)
                .map((v) => get(get(v.schema.properties, tag), "const"))
                .find((v) => v !== undefined)
            : undefined;
        put(`/${key}/${tagged === undefined ? i : escapeKey(`${tag}=${tagged}`)}`, child);
      }
    }
  }
  return out;
}

const pattern = "/patternProperties/";
const property = "/properties/";
const closed = (nodes: readonly Node[], children: ReadonlyMap<string, Node[]>) =>
  nodes.some(({ schema }) => schema.additionalProperties === false || schema.unevaluatedProperties === false) &&
  ![...children.keys()].some((key) => key.startsWith(pattern));

const mayGrow = (nodes: readonly Node[]) => nodes.some(({ schema }) => schema["x-factory-open"] === true);
const required = (nodes: readonly Node[]) => new Set(nodes.flatMap(({ schema }) => list(schema.required)));

export type ShapeRule =
  "closed-object-field-added" | "closed-object-opened" | "open-object-closed" | "open-object-field-required";

export function compareShapes(
  before: JsonObject,
  after: JsonObject,
  oldSide: ShapeSide,
  newSide: ShapeSide,
  directions: { readonly input: boolean; readonly output: boolean },
  report: (rule: ShapeRule, path: string, ref?: string) => void,
): void {
  const stack: (readonly [readonly Node[], readonly Node[]])[] = [];
  const same = (a: readonly Node[], b: readonly Node[]) =>
    a.length === b.length && a.every((n, i) => n.schema === b[i]?.schema);
  function visit(
    a: readonly Node[],
    b: readonly Node[],
    path: string,
    anchor?: string,
    inherited?: { readonly closed: boolean; readonly children: ReadonlyMap<string, Node[]> },
  ) {
    if (stack.some(([x, y]) => same(x, a) && same(y, b))) return;
    stack.push([a, b]);
    const ref = a.length === 1 && b.length === 1 ? a[0]?.schema.$ref : undefined;
    if (
      typeof ref === "string" &&
      (!ref.startsWith("#") || ref.startsWith(COMPONENT)) &&
      isDeepStrictEqual(a[0]?.schema, b[0]?.schema)
    ) {
      anchor = ref;
      path = "";
    }
    const old = conjuncts(a, oldSide);
    const next = conjuncts(b, newSide);
    const left = children(old, oldSide);
    const right = children(next, newSide);
    const oldClosed = closed(old, left) || inherited?.closed === true;
    const newClosed = closed(next, right);
    if (directions.output && !inherited && oldClosed && !newClosed) report("closed-object-opened", path, anchor);
    if (directions.input && !inherited && !oldClosed && newClosed) report("open-object-closed", path, anchor);
    if (directions.output && mayGrow(old)) {
      const before = required(old);
      for (const name of required(next))
        if (!before.has(name))
          report("open-object-field-required", `${path}${property}${escapeKey(String(name))}`, anchor);
    }
    const oldPatterns = [...left.keys()].filter((key) => key.startsWith(pattern));
    const newPatterns = [...right.keys()].filter((key) => key.startsWith(pattern));
    for (const [key, child] of right) {
      const previous =
        left.get(key) ??
        inherited?.children.get(key) ??
        (key.startsWith(pattern) && oldPatterns.length === 1 && newPatterns.length === 1
          ? left.get(oldPatterns[0] ?? "")
          : undefined) ??
        (key.startsWith("/prefixItems/") ? left.get("/items") : undefined);
      if (directions.output && oldClosed && key.startsWith(property) && !previous)
        report("closed-object-field-added", path + key, anchor);
      if (key === "/then" || key === "/else" || key.startsWith("/dependentSchemas/"))
        visit(previous ?? [], child, path + key, anchor, { closed: oldClosed, children: left });
      else if (previous) visit(previous, child, path + key, anchor);
    }
    stack.pop();
  }
  visit([node(before, oldSide)], [node(after, newSide)], "");
}
