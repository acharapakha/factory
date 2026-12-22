// The settings key catalogue: loads settings/keys.yaml, runs the catalogue checks, and emits the
// generated settings schemas (published form) with their TypeScript, written here directly because
// template keys are beyond json-schema-to-typescript. Dev-only.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import { parseDocument, visit } from "yaml";
import formats from "../src/formats.ts";
import { AUTHORITY } from "./authority.ts";
import type { Finding } from "./checks.ts";
import { ANNOTATIONS, DIALECT, MAX_SAFE } from "./profile.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, parseId } from "./schemas.ts";
import { HTTP_WRITES, KEYS_FILE, LAYERS, type Layer, patchName, settingsIds, urn, WRITABLE } from "./settings-ids.ts";

const APPLY_POINTS = [
  "immediate",
  "next_tool_call",
  "next_egress",
  "next_dispatch",
  "next_turn",
  "next_session",
  "next_stage",
  "new_items",
] as const;
const MERGES = ["override", "min", "restrict", "union_deny", "set_union_minus_deny"] as const;
const GATES = ["none", "t3", "t3_citation"] as const;
const DEFAULT_SOURCES = ["host", "user", "pack", "project"] as const;

const DURATION = "urn:factory:common:Duration:1";

// ---------- the catalogue, as the meta-schema guarantees it ----------

type KeyType =
  | "boolean"
  | "duration"
  | { readonly integer: Bounds }
  | { readonly number: Bounds }
  | { readonly string: { readonly pattern?: string; readonly minLength?: number; readonly maxLength?: number } }
  | { readonly enum: readonly string[] }
  | { readonly list: KeyType }
  | { readonly set: KeyType }
  | { readonly object: { readonly required?: Fields; readonly optional?: Fields } }
  | { readonly variants: { readonly [tag: string]: Fields } }
  | { readonly ref: string };
interface Bounds {
  readonly minimum?: number;
  readonly maximum?: number;
}
interface Fields {
  readonly [name: string]: KeyType;
}
type Point = (typeof APPLY_POINTS)[number];
type Points = Point | readonly Point[];
interface Condition {
  readonly key: string;
  readonly equals: string;
  readonly at: Point;
}
type Apply =
  | Point
  | { readonly at: Point; readonly when: readonly Condition[] }
  | { readonly tighten: Points; readonly loosen?: Points };

interface KeyEntry {
  readonly key: string;
  readonly group: string;
  readonly type: KeyType;
  readonly default?: Json;
  readonly defaults?: JsonObject;
  readonly default_source?: (typeof DEFAULT_SOURCES)[number];
  readonly merge: (typeof MERGES)[number];
  readonly max_layer: Exclude<Layer, "defaults">;
  readonly min_layer?: Exclude<Layer, "defaults">;
  readonly machine_settable: boolean;
  readonly widen_gate: (typeof GATES)[number];
  readonly apply: Apply;
  readonly widenable?: true;
  readonly pending?: true;
}
type Param = { readonly members: readonly string[] } | { readonly pattern: string };
interface Catalogue {
  readonly params: { readonly [name: string]: Param };
  readonly constraints?: readonly { readonly key: string; readonly at_least: string }[];
  readonly keys: readonly KeyEntry[];
}

// Catalogue and KeyEntry mirror scripts/settings-keys.schema.json: change them together. The
// constraint test and the negative fixtures fail if the two drift on a rule the checks rely on.
let compiledMeta: ValidateFunction<Catalogue> | undefined;
/** The meta-schema check, compiled on first use. */
function metaSchema(): ValidateFunction<Catalogue> {
  compiledMeta ??= new Ajv2020({ allErrors: true, strict: false }).compile<Catalogue>(
    JSON.parse(readFileSync(join(import.meta.dirname, "settings-keys.schema.json"), "utf8")),
  );
  return compiledMeta;
}

// ---------- resolved keys ----------

/** A catalogue key after closed params are expanded: a fixed key, or a map over open params. */
interface Resolved {
  readonly name: string;
  readonly entry: KeyEntry;
  /** The open params' joined key pattern, for a map key. */
  readonly mapKey?: string;
  /** How many open params the map key joins. */
  readonly arity: number;
  readonly default?: Json;
}

const PARAM = /\{([a-z][A-Za-z0-9]*)\}/g;

function paramsOf(key: string): string[] {
  return [...key.matchAll(PARAM)].map((m) => m[1] ?? "");
}

function finding(rule: string, what: string, fix: string): Finding {
  return { check: "settings", rule, file: KEYS_FILE, what, fix };
}

/** Names a map key must never take: Object.prototype's own members, and prototype. */
const RESERVED = [...Object.getOwnPropertyNames(Object.prototype), "prototype"];

function matchesWhole(pattern: string, name: string): boolean {
  try {
    return new RegExp(`^(?:${pattern})$`, "u").test(name);
  } catch {
    return false; // pattern-invalid reports it
  }
}

/** Expands closed params; reports unknown params and a mix of closed and open ones. */
function resolveKeys(catalogue: Catalogue, out: Finding[]): Resolved[] {
  const resolved: Resolved[] = [];
  for (const entry of catalogue.keys) {
    const names = paramsOf(entry.key);
    const params = names.map((n) => catalogue.params[n]);
    const unknown = names.filter((_, i) => params[i] === undefined);
    if (unknown.length > 0) {
      out.push(
        finding(
          "template-params",
          `${entry.key} uses ${unknown.map((n) => `{${n}}`).join(", ")}, which params does not declare`,
          "Declare the param under params, or fix its name",
        ),
      );
      continue;
    }
    const reserved = params.flatMap((p, i) =>
      p !== undefined && "pattern" in p && RESERVED.some((r) => matchesWhole(p.pattern, r)) ? [names[i]] : [],
    );
    if (reserved.length > 0) {
      out.push(
        finding(
          "template-params",
          `${entry.key}: the pattern of {${reserved.join("}, {")}} admits an Object.prototype name, which a map lookup would confuse with an inherited member`,
          "Exclude the reserved names with a lookahead, e.g. (?!(?:constructor|prototype)(?![a-z0-9_-]))",
        ),
      );
      continue;
    }
    const closed = params.filter((p) => p !== undefined && "members" in p);
    if (closed.length > 0 && closed.length < params.length) {
      out.push(
        finding(
          "template-params",
          `${entry.key} mixes closed and open params`,
          "Use only closed params (expanded into fixed keys) or only open params (a map)",
        ),
      );
      continue;
    }
    if (closed.length === 0 && names.length > 0) {
      const reserved = `(?!(?:${[...AUTHORITY].join("|")})$)`;
      const mapKey = `^${reserved}${params.map((p) => (p !== undefined && "pattern" in p ? `(?:${p.pattern})` : "")).join("\\.")}$`;
      resolved.push({
        name: entry.key,
        entry,
        mapKey,
        arity: names.length,
        ...(entry.default === undefined ? {} : { default: entry.default }),
      });
      continue;
    }
    // Every combination of the closed params' members, in declaration order.
    let combos: Record<string, string>[] = [{}];
    for (const [i, name] of names.entries()) {
      const p = params[i];
      const members = p !== undefined && "members" in p ? p.members : [];
      combos = combos.flatMap((c) => members.map((m) => ({ ...c, [name]: m })));
    }
    for (const combo of combos) {
      const name = entry.key.replace(PARAM, (_, p: string) => combo[p] ?? "");
      const member = names.length === 1 ? combo[names[0] ?? ""] : undefined;
      const each = member === undefined ? undefined : entry.defaults?.[member];
      const value = each ?? entry.default;
      resolved.push({ name, entry, arity: 0, ...(value === undefined ? {} : { default: value }) });
    }
  }
  return resolved;
}

// ---------- type rendering ----------

function isPoint(p: Points): p is Point {
  return typeof p === "string";
}
const pointsOf = (p: Points): readonly Point[] => (isPoint(p) ? [p] : p);

/** A fixed key's property is its value schema; a template key's is a map of it. */
const keyed =
  (value: (k: Resolved) => JsonObject) =>
  (k: Resolved): JsonObject =>
    k.mapKey === undefined
      ? value(k)
      : {
          type: "object",
          "x-factory-map": { key: k.mapKey },
          patternProperties: { [k.mapKey]: value(k) },
          additionalProperties: false,
        };

/** Reuse the generator's value schemas, including map keys, for pack defaults. */
export function packSettings(root: string, ajv: Ajv2020) {
  const catalogue = readCatalogue(root);
  if (!("keys" in catalogue)) throw new Error(catalogue.what);
  const findings: Finding[] = [];
  const keys = resolveKeys(catalogue, findings);
  if (findings.length > 0) throw new Error(findings.map((f) => f.what).join(", "));
  const schema = keyed((k) => schemaOf(k.entry.type));
  const byName = new Map(keys.map((k) => [k.name, k]));
  if (byName.size !== keys.length) throw new Error("duplicate settings key");
  const validators = new Map<string, ValidateFunction>();
  const setting = (name: string, value: unknown, group?: "policy" | "work"): boolean => {
    const key = byName.get(name);
    if (!key || key.entry.pending) return false;
    const layer = group === undefined ? "work_type" : "project";
    const entry = key.entry;
    if (rank(entry.max_layer) < rank(layer) || rank(entry.min_layer ?? "machine") > rank(layer)) return false;
    if (group !== undefined && (entry.group !== group || entry.machine_settable !== (group === "work"))) return false;
    const validate = validators.get(name) ?? ajv.compile(schema(key));
    validators.set(name, validate);
    return validate(value);
  };
  return { setting, settingDefault: (name: string) => byName.get(name)?.default };
}

/** The JSON Schema of a value of the type (published form). */
function schemaOf(t: KeyType): JsonObject {
  if (t === "boolean") return { type: "boolean" };
  if (t === "duration") return { $ref: DURATION };
  if ("integer" in t) {
    return { type: "integer", minimum: t.integer.minimum ?? -MAX_SAFE, maximum: t.integer.maximum ?? MAX_SAFE };
  }
  if ("number" in t) return { type: "number", ...t.number };
  if ("string" in t) return { type: "string", ...t.string };
  if ("enum" in t) return { type: "string", enum: [...t.enum] };
  if ("list" in t) return { type: "array", items: schemaOf(t.list) };
  if ("set" in t) return { type: "array", uniqueItems: true, "x-factory-set": true, items: schemaOf(t.set) };
  if ("object" in t) return objectSchema(t.object.required ?? {}, t.object.optional ?? {});
  if ("variants" in t) {
    return {
      type: "object",
      oneOf: Object.entries(t.variants).map(([tag, fields]) => objectSchema(fields, {}, tag)),
      discriminator: { propertyName: "variant" },
    };
  }
  return { $ref: t.ref };
}

/** A closed object; a variant of a tagged union (`tag`) also carries its required `variant` const. */
function objectSchema(required: Fields, optional: Fields, tag?: string): JsonObject {
  const properties: Record<string, Json> = tag === undefined ? {} : { variant: { const: tag } };
  for (const [k, v] of Object.entries(required)) properties[k] = schemaOf(v);
  for (const [k, v] of Object.entries(optional)) properties[k] = schemaOf(v);
  const names = [...(tag === undefined ? [] : ["variant"]), ...Object.keys(required)];
  return {
    type: "object",
    additionalProperties: false,
    ...(names.length > 0 ? { required: names } : {}),
    properties,
  };
}

/**
 * A value schema that also accepts null, "unset at this layer" in a patch: `[T, "null"]` where the
 * schema has one type, and a oneOf with null for a reference or a union.
 */
function nullable(s: JsonObject): JsonObject {
  const { type } = s;
  if (typeof type !== "string" || s.oneOf !== undefined) return { oneOf: [s, { type: "null" }] };
  return { ...s, type: [type, "null"], ...(Array.isArray(s.enum) ? { enum: [...s.enum, null] } : {}) };
}

/** Collects the type imports a generated module needs. */
class Imports {
  private readonly names = new Map<string, string>();
  ref(id: string): string {
    const p = parseId(id);
    if (p === undefined) throw new Error(`settings: ${id} is not a schema URN`);
    this.names.set(p.name, `../${p.family}/${p.name}.ts`);
    return p.name;
  }
  local(name: string): string {
    this.names.set(name, `./${name}.ts`);
    return name;
  }
  render(self: string): string {
    return [...this.names]
      .filter(([name]) => name !== self)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, from]) => `import type { ${name} } from "${from}";\n`)
      .join("");
  }
}

const lit = (v: string): string => JSON.stringify(v);

function tsOf(t: KeyType, im: Imports): string {
  if (t === "boolean") return "boolean";
  if (t === "duration") return im.ref(DURATION);
  if ("integer" in t || "number" in t) return "number";
  if ("string" in t) return "string";
  if ("enum" in t) return t.enum.map(lit).join(" | ");
  if ("list" in t) return `(${tsOf(t.list, im)})[]`;
  if ("set" in t) return `(${tsOf(t.set, im)})[]`;
  if ("object" in t) return tsObject(t.object.required ?? {}, t.object.optional ?? {}, im);
  if ("variants" in t) {
    return Object.entries(t.variants)
      .map(([tag, fields]) => tsObject(fields, {}, im, `variant: ${lit(tag)}; `))
      .join(" | ");
  }
  return im.ref(t.ref);
}

function tsObject(required: Fields, optional: Fields, im: Imports, head = ""): string {
  const fields = [
    ...Object.entries(required).map(([k, v]) => `${lit(k)}: ${tsOf(v, im)}; `),
    ...Object.entries(optional).map(([k, v]) => `${lit(k)}?: ${tsOf(v, im)}; `),
  ];
  return `{ ${head}${fields.join("")}}`;
}

/** The TS index key of a map over `arity` open params, joined by ".". */
function tsMapKey(arity: number): string {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the TS template-literal type, not a JS placeholder
  const part = "${string}";
  return arity === 1 ? "string" : `\`${Array.from({ length: arity }, () => part).join(".")}\``;
}

// ---------- the catalogue checks ----------

const RANK: ReadonlyMap<string, number> = new Map(LAYERS.map((l, i) => [l, i]));
const rank = (l: string): number => RANK.get(l) ?? -1;

/** Duration text to milliseconds; a month counts as 30 days, enough to order catalogue defaults. */
const UNIT_MS: ReadonlyMap<string, number> = new Map([
  ["ms", 1],
  ["s", 1000],
  ["m", 60_000],
  ["h", 3_600_000],
  ["d", 86_400_000],
  ["mo", 2_592_000_000],
]);
function durationMs(text: Json | undefined): number | undefined {
  const m = typeof text === "string" ? /^([0-9]+)(ms|s|m|h|d|mo)$/.exec(text) : null;
  return m === null ? undefined : Number(m[1]) * (UNIT_MS.get(m[2] ?? "") ?? Number.NaN);
}

function checkEntry(e: KeyEntry, catalogue: Catalogue, out: Finding[]): void {
  const names = paramsOf(e.key);
  const closed =
    names.length > 0 &&
    names.every((n) => {
      const p = catalogue.params[n];
      return p !== undefined && "members" in p;
    });
  const open = names.length > 0 && !closed;
  const given = [e.default !== undefined, e.defaults !== undefined, e.default_source !== undefined].filter(Boolean);
  if (given.length > 1) {
    out.push(finding("default-form", `${e.key} has more than one of default, defaults and default_source`, "Keep one"));
  } else if (e.defaults !== undefined) {
    const members = names.length === 1 ? catalogue.params[names[0] ?? ""] : undefined;
    const want = members !== undefined && "members" in members ? [...members.members].sort() : undefined;
    if (want === undefined || JSON.stringify(Object.keys(e.defaults).sort()) !== JSON.stringify(want)) {
      out.push(
        finding(
          "default-form",
          `${e.key} has defaults, which only a key with one closed param may have, with one value per member`,
          "Give one value per member of the param, or use default",
        ),
      );
    }
  } else if (given.length === 0 && !open) {
    out.push(
      finding(
        "default-form",
        `${e.key} has no default`,
        "Add default, defaults or default_source (host, user, pack or project)",
      ),
    );
  }

  const ordered = e.merge === "min" || e.merge === "restrict";
  const apply = e.apply;
  const fits =
    typeof apply === "string" || "at" in apply
      ? !ordered && e.merge !== "union_deny"
      : e.merge === "union_deny"
        ? apply.loosen === undefined
        : ordered && apply.loosen !== undefined;
  if (!fits) {
    out.push(
      finding(
        "apply-kind",
        `${e.key} (merge ${e.merge}) declares apply that does not match its kind`,
        "min and restrict take { tighten, loosen }; union_deny takes { tighten }; override and set_union_minus_deny take one apply point, or { at, when }",
      ),
    );
  }

  if (!e.machine_settable && e.max_layer === "machine") {
    out.push(
      finding(
        "policy-machine",
        `${e.key} is a policy key (machine_settable: false) with max_layer: machine`,
        "A policy key never has max_layer: machine; raise it to user or above",
      ),
    );
  }
  if ((e.group === "policy" || e.key.startsWith("policy.")) && e.machine_settable) {
    out.push(
      finding(
        "policy-machine",
        `${e.key} is a policy key (policy group or policy.* name) but machine_settable is true`,
        "Every policy key has machine_settable: false",
      ),
    );
  }

  if (e.min_layer !== undefined && rank(e.min_layer) > rank(e.max_layer)) {
    out.push(
      finding(
        "layer-range",
        `${e.key} has min_layer ${e.min_layer} above its max_layer ${e.max_layer}`,
        "Set min_layer at or below max_layer",
      ),
    );
  }

  if (
    e.widenable === true &&
    (e.machine_settable || names.length > 0 || !ordered || rank(e.max_layer) < rank("project"))
  ) {
    out.push(
      finding(
        "widenable",
        `${e.key} is widenable but is not a fixed policy key with merge min or restrict that a project may set`,
        "Remove widenable, or fix the key's attributes",
      ),
    );
  }
}

function checkPatterns(catalogue: Catalogue, out: Finding[]): void {
  const bad = (where: string, source: string): void => {
    try {
      new RegExp(source, "u");
    } catch {
      out.push(finding("pattern-invalid", `${where} is not a valid regular expression`, "Fix the pattern"));
    }
  };
  for (const [name, p] of Object.entries(catalogue.params))
    if ("pattern" in p) bad(`params.${name}.pattern`, p.pattern);
  const walk = (t: KeyType, where: string): void => {
    if (typeof t === "string") return;
    if ("string" in t && t.string.pattern !== undefined) bad(`${where} pattern`, t.string.pattern);
    if ("list" in t) walk(t.list, where);
    if ("set" in t) walk(t.set, where);
    if ("object" in t)
      for (const f of [t.object.required ?? {}, t.object.optional ?? {}])
        for (const v of Object.values(f)) walk(v, where);
    if ("variants" in t) for (const f of Object.values(t.variants)) for (const v of Object.values(f)) walk(v, where);
  };
  for (const e of catalogue.keys) walk(e.type, `${e.key} type`);
}

function refsOf(t: KeyType): string[] {
  if (typeof t === "string") return t === "duration" ? [DURATION] : [];
  if ("ref" in t) return [t.ref];
  if ("list" in t) return refsOf(t.list);
  if ("set" in t) return refsOf(t.set);
  if ("object" in t)
    return [...Object.values(t.object.required ?? {}), ...Object.values(t.object.optional ?? {})].flatMap(refsOf);
  if ("variants" in t) return Object.values(t.variants).flatMap((f) => Object.values(f).flatMap(refsOf));
  return [];
}

// ---------- emission ----------

interface Emitted {
  readonly name: string;
  readonly schema: JsonObject;
  readonly ts: string;
  /** The validator module, when not the family's: keeps each generated module under the formatter's size limit. */
  readonly module?: string;
}

/** The module for the layer patches and the write command. */
const PATCH_MODULE = "settings-patch";

function doc(description: string): string {
  return `/**\n * ${description}\n */\n`;
}

type SetStep =
  string | { readonly map: "*" } | { readonly items: "*" } | { readonly when: string; readonly equals: string };

function collectSetPaths(
  keys: readonly Resolved[],
  byId: ReadonlyMap<string, JsonObject>,
): (readonly [string, ...SetStep[]])[] {
  const paths: (readonly [string, ...SetStep[]])[] = [];
  const walk = (keyName: string, node: JsonObject, steps: readonly SetStep[], seen: ReadonlySet<string>): void => {
    if (typeof node.$ref === "string") {
      if (seen.has(node.$ref)) return;
      const target = byId.get(node.$ref);
      if (target !== undefined) walk(keyName, target, steps, new Set([...seen, node.$ref]));
      return;
    }
    if (node["x-factory-set"] === true) {
      paths.push([keyName, ...steps]);
      if (isObject(node.items)) walk(keyName, node.items, [...steps, { items: "*" }], seen);
      return;
    }
    if (node.type === "array" && isObject(node.items)) {
      walk(keyName, node.items, [...steps, { items: "*" }], seen);
    }
    if (node["x-factory-map"] !== undefined && isObject(node.patternProperties)) {
      for (const v of Object.values(node.patternProperties)) {
        if (isObject(v)) walk(keyName, v, [...steps, { map: "*" }], seen);
      }
    }
    if (isObject(node.properties)) {
      for (const [prop, propSchema] of Object.entries(node.properties)) {
        if (isObject(propSchema)) walk(keyName, propSchema, [...steps, prop], seen);
      }
    }
    if (Array.isArray(node.oneOf)) {
      const disc =
        isObject(node.discriminator) && typeof node.discriminator.propertyName === "string"
          ? node.discriminator.propertyName
          : undefined;
      for (const branch of node.oneOf) {
        if (!isObject(branch)) continue;
        const tagNode = disc !== undefined && isObject(branch.properties) ? branch.properties[disc] : undefined;
        const tag =
          disc !== undefined && isObject(tagNode) && typeof tagNode.const === "string" ? tagNode.const : undefined;
        walk(
          keyName,
          branch,
          disc !== undefined && tag !== undefined ? [...steps, { when: disc, equals: tag }] : steps,
          seen,
        );
      }
    }
  };
  const keySchema = keyed((k) => schemaOf(k.entry.type));
  for (const k of keys) walk(k.name, keySchema(k), [], new Set());
  return paths;
}

function renderSetStep(step: SetStep): string {
  if (typeof step === "string") return lit(step);
  if ("map" in step) return '{ map: "*" }';
  if ("items" in step) return '{ items: "*" }';
  return `{ when: ${lit(step.when)}, equals: ${lit(step.equals)} }`;
}

function emit(
  keys: readonly Resolved[],
  catalogue: Catalogue,
  published: readonly Authored[],
): { schemas: Emitted[]; files: Map<string, string> } {
  const all = keys.map((k) => k.name);
  const policy = keys.filter((k) => !k.entry.machine_settable).map((k) => k.name);
  const widenable = keys.filter((k) => k.entry.widenable === true);
  const out: Emitted[] = [];
  const root = (name: string, description: string, body: JsonObject): JsonObject => ({
    $schema: DIALECT,
    $id: urn(name),
    title: name,
    description,
    ...body,
  });

  // A record of every key: a fixed key holds `value`, a map key holds a map of `value`.
  const record = (
    name: string,
    description: string,
    members: readonly Resolved[],
    property: (k: Resolved) => JsonObject,
    entry: (k: Resolved, im: Imports) => string,
    required: boolean,
  ): Emitted => {
    const properties: Record<string, Json> = {};
    for (const k of members) properties[k.name] = property(k);
    const im = new Imports();
    const fields = members
      .map((k) => {
        const v = entry(k, im);
        const t = k.mapKey === undefined ? v : `{ [key: ${tsMapKey(k.arity)}]: ${v} }`;
        return `  ${lit(k.name)}${required ? "" : "?"}: ${t};\n`;
      })
      .join("");
    const ts = `${doc(description)}export interface ${name} {\n${fields}}\n`;
    return {
      name,
      schema: root(name, description, {
        type: "object",
        additionalProperties: false,
        ...(required ? { required: members.map((k) => k.name) } : {}),
        properties,
      }),
      ts: `${im.render(name)}\n${ts}`,
    };
  };
  const enumOf = (name: string, description: string, members: readonly string[]): Emitted => ({
    name,
    schema: root(name, description, { type: "string", enum: [...members] }),
    ts: `${doc(description)}export type ${name} = ${members.map(lit).join(" | ")};\n`,
  });

  out.push(
    enumOf("SettingsLayer", "A settings layer, lowest first; defaults is written only by release promotion.", LAYERS),
    enumOf("SettingsApplyPoint", "When a changed settings value takes effect.", APPLY_POINTS),
    enumOf("SettingsKey", "A key of the settings catalogue; a template key names the whole map.", all),
  );

  const instanceKeys = keys.filter((k) => rank(k.entry.min_layer ?? "machine") <= rank("user"));
  for (const [name, selected, project] of [
    ["SettingsExplainRequest", keys, true],
    ["InstanceSettingsExplainRequest", instanceKeys, false],
  ] as const) {
    const description = project
      ? "Select one effective setting and optionally one member of a template key."
      : "Select an instance setting for the owner, optionally for a specific machine.";
    const keyType = project ? "SettingsKey" : selected.map((k) => lit(k.name)).join(" | ");
    const templateType = project
      ? "TemplateSettingsKey"
      : selected
          .filter((k) => k.mapKey !== undefined)
          .map((k) => lit(k.name))
          .join(" | ");
    out.push({
      name,
      module: "settings-explain",
      schema: root(name, description, {
        $comment: "lifecycle: draft.",
        type: "object",
        additionalProperties: false,
        required: ["key"],
        properties: {
          ...(project
            ? {
                itemId: { $ref: "urn:factory:common:ItemId:1" },
                runId: { $ref: "urn:factory:common:RunId:1" },
              }
            : {}),
          machineId: { $ref: "urn:factory:common:Id:1" },
          key: project ? { $ref: urn("SettingsKey") } : { type: "string", enum: selected.map((k) => k.name) },
          member: { type: "string" },
        },
        anyOf: [
          { properties: { member: false } },
          ...selected.flatMap(({ name, mapKey }) =>
            mapKey === undefined
              ? []
              : [{ properties: { key: { const: name }, member: { type: "string", pattern: mapKey } } }],
          ),
        ],
      }),
      ts:
        'import type { Id } from "../common/Id.ts";\n' +
        (project
          ? 'import type { ItemId } from "../common/ItemId.ts";\n' +
            'import type { RunId } from "../common/RunId.ts";\n' +
            'import type { SettingsKey } from "./SettingsKey.ts";\n' +
            'import type { TemplateSettingsKey } from "../../settings/keys.ts";\n'
          : "") +
        `${doc(description)}export type ${name} = { ${project ? "itemId?: ItemId; runId?: RunId; " : ""}machineId?: Id } & (` +
        `{ key: ${keyType}; member?: never }${templateType ? ` | { key: ${templateType}; member: string }` : ""});\n`,
    });
  }

  const valueTs = (k: Resolved, im: Imports): string => tsOf(k.entry.type, im);
  out.push(
    record(
      "SettingsValues",
      "Every resolved settings value: each fixed key, and each template key as a map from its parameters.",
      keys,
      keyed((k) => schemaOf(k.entry.type)),
      valueTs,
      true,
    ),
  );
  // A union_deny key cannot be unset: its entries are never removed (a replacement list that drops an
  // entry needs the prior value to detect, so domain validation does that).
  const unsettable = (k: Resolved): boolean => k.entry.merge !== "union_deny";
  const patchTs = (k: Resolved, im: Imports): string =>
    `${im.local("SettingsValues")}[${lit(k.name)}]${k.mapKey === undefined ? "" : `[${tsMapKey(k.arity)}]`}${unsettable(k) ? " | null" : ""}`;
  const patchValue = (k: Resolved): JsonObject =>
    unsettable(k) ? nullable(schemaOf(k.entry.type)) : schemaOf(k.entry.type);
  // Each key's patch check is written once, in SettingsPatch; a layer's patch refers to it and only
  // limits which keys may appear. Seven inline copies of every check would make the validator module
  // several times larger.
  const anyLayer = record(
    "SettingsPatch",
    "A change to settings at any layer: each key optional, null unsets it at that layer. On the wire a patch is always one layer's: SettingsPatchFor<L>.",
    keys,
    keyed(patchValue),
    patchTs,
    false,
  );
  out.push({ ...anyLayer, module: PATCH_MODULE });
  const layerKeys = new Map<Layer, Resolved[]>();
  for (const layer of WRITABLE) {
    const members = keys.filter(
      (k) =>
        rank(k.entry.max_layer) >= rank(layer) &&
        rank(k.entry.min_layer ?? "machine") <= rank(layer) &&
        (layer !== "machine" || k.entry.machine_settable),
    );
    layerKeys.set(layer, members);
    const allowed = new Set(members.map((k) => k.name));
    const name = patchName(layer);
    const description = `A change to the ${layer} layer: only keys whose max_layer is ${layer} or above (and min_layer, if set, at or below)${layer === "machine" ? ", and no policy key" : ""}; null unsets a key.`;
    const im = new Imports();
    const fields = keys
      .map((k) => {
        if (!allowed.has(k.name)) return `  ${lit(k.name)}?: never;\n`;
        const v = patchTs(k, im);
        const t = k.mapKey === undefined ? v : `{ [key: ${tsMapKey(k.arity)}]: ${v} }`;
        return `  ${lit(k.name)}?: ${t};\n`;
      })
      .join("");
    out.push({
      name,
      schema: root(name, description, {
        type: "object",
        $ref: urn("SettingsPatch"),
        additionalProperties: false,
        properties: Object.fromEntries(members.map((k) => [k.name, true])),
      }),
      ts: `${im.render(name)}\n${doc(description)}export interface ${name} {\n${fields}}\n`,
      module: PATCH_MODULE,
    });
  }

  const provenance: Emitted = {
    name: "SettingsKeyProvenance",
    schema: root("SettingsKeyProvenance", "Where one resolved settings value came from.", {
      type: "object",
      additionalProperties: false,
      required: ["layer", "revision", "mergeRule", "widenGate"],
      properties: {
        layer: { $ref: urn("SettingsLayer") },
        revision: { type: "integer", minimum: 0, maximum: MAX_SAFE },
        mergeRule: { type: "string", enum: [...MERGES] },
        widenGate: { type: "string", enum: [...GATES] },
        presetOrigin: { $ref: "urn:factory:common:Id:1" },
        grantRef: { $ref: "urn:factory:common:Id:1" },
      },
    }),
    ts:
      'import type { Id } from "../common/Id.ts";\nimport type { SettingsLayer } from "./SettingsLayer.ts";\n\n' +
      `${doc("Where one resolved settings value came from.")}export interface SettingsKeyProvenance {\n` +
      `  layer: SettingsLayer;\n  revision: number;\n  mergeRule: ${MERGES.map(lit).join(" | ")};\n` +
      `  widenGate: ${GATES.map(lit).join(" | ")};\n  presetOrigin?: Id;\n  grantRef?: Id;\n}\n`,
  };
  out.push(
    provenance,
    record(
      "SettingsProvenance",
      "The provenance of every resolved settings value, keyed as SettingsValues is.",
      keys,
      keyed(() => ({ $ref: urn("SettingsKeyProvenance") })),
      (_, im) => im.local("SettingsKeyProvenance"),
      true,
    ),
  );

  const readinessCodes = [
    "missing_binding",
    "unverified_binding",
    "invalid_override",
    "missing_profile",
    "auto_ship_unavailable",
    "expired_widen",
  ];
  const provenanceRef = { $ref: urn("SettingsKeyProvenance") };
  const revision = { type: "integer", minimum: 0, maximum: MAX_SAFE };
  const effectiveDescription = "One effective setting, its contributing layers, and readiness to use it.";
  out.push({
    name: "EffectiveSettings",
    module: "settings-explain",
    schema: root("EffectiveSettings", effectiveDescription, {
      $comment: "lifecycle: draft.",
      type: "object",
      additionalProperties: false,
      required: ["key", "value", "provenance", "contributors", "revision", "policyVersion", "conflicts", "readiness"],
      properties: {
        key: { $ref: urn("SettingsKey") },
        member: { type: "string" },
        value: true,
        provenance: provenanceRef,
        contributors: { type: "array", items: provenanceRef },
        revision,
        policyVersion: revision,
        pendingApplyPoint: { $ref: urn("SettingsApplyPoint") },
        conflicts: { type: "array", items: { const: "invalid_override" }, uniqueItems: true, "x-factory-set": true },
        readiness: {
          type: "object",
          additionalProperties: false,
          required: ["status", "codes"],
          properties: {
            status: { type: "string", enum: ["ready", "blocked", "degraded"] },
            codes: {
              type: "array",
              items: { type: "string", enum: readinessCodes },
              uniqueItems: true,
              "x-factory-set": true,
            },
          },
        },
      },
      discriminator: { propertyName: "key" },
      oneOf: keys.map((k): JsonObject => {
        const key = { const: k.name };
        const value = schemaOf(k.entry.type);
        const whole = { properties: { member: false, value: keyed(() => value)(k) } };
        return k.mapKey === undefined
          ? { properties: { key, ...whole.properties } }
          : {
              properties: { key },
              oneOf: [
                whole,
                {
                  required: ["member"],
                  properties: { member: { type: "string", pattern: k.mapKey }, value },
                },
              ],
            };
      }),
    }),
    ts:
      'import type { SettingsApplyPoint } from "./SettingsApplyPoint.ts";\n' +
      'import type { SettingsKey } from "./SettingsKey.ts";\n' +
      'import type { SettingsKeyProvenance } from "./SettingsKeyProvenance.ts";\n' +
      'import type { SettingsValues } from "./SettingsValues.ts";\n' +
      'import type { TemplateSettingsKey } from "../../settings/keys.ts";\n' +
      `${doc(effectiveDescription)}export type EffectiveSettings = {\n` +
      `  provenance: SettingsKeyProvenance; contributors: SettingsKeyProvenance[]; revision: number; policyVersion: number;\n` +
      `  pendingApplyPoint?: SettingsApplyPoint; conflicts: "invalid_override"[];\n` +
      `  readiness: { status: "ready" | "blocked" | "degraded"; codes: (${readinessCodes.map(lit).join(" | ")})[] };\n` +
      `} & ({ [K in SettingsKey]: { key: K; member?: never; value: SettingsValues[K] } }[SettingsKey] |\n` +
      `  { [K in TemplateSettingsKey]: { key: K; member: string; value: SettingsValues[K][keyof SettingsValues[K]] } }[TemplateSettingsKey]);\n`,
  });

  // PolicyWidenDelta: one variant per widenable key, so fromBaseline and toValue have that key's type.
  const deltaDescription =
    "An explicit project widening of one policy key relative to the pack preset baseline; never above a stricter user value.";
  const deltaFields = (k: Resolved): Record<string, Json> => ({
    widen: { const: true },
    targetKey: { const: k.name },
    fromBaseline: schemaOf(k.entry.type),
    toValue: schemaOf(k.entry.type),
    reason: { type: "string", minLength: 1 },
    citationRef: { $ref: "urn:factory:common:Id:1" },
    expiresAt: { $ref: "urn:factory:common:Instant:1" },
  });
  const dim = new Imports();
  dim.ref("urn:factory:common:Id:1");
  dim.ref("urn:factory:common:Instant:1");
  dim.local("SettingsValues");
  const deltaTs = widenable
    .map(
      (k) =>
        `  | { widen: true; targetKey: ${lit(k.name)}; fromBaseline: SettingsValues[${lit(k.name)}]; ` +
        `toValue: SettingsValues[${lit(k.name)}]; reason: string; citationRef: Id; expiresAt?: Instant }\n`,
    )
    .join("");
  out.push({
    name: "PolicyWidenDelta",
    schema: root("PolicyWidenDelta", deltaDescription, {
      type: "object",
      oneOf: widenable.map((k) => ({
        type: "object",
        additionalProperties: false,
        required: ["widen", "targetKey", "fromBaseline", "toValue", "reason", "citationRef"],
        properties: deltaFields(k),
      })),
      discriminator: { propertyName: "targetKey" },
    }),
    ts: `${dim.render("PolicyWidenDelta")}\n${doc(deltaDescription)}export type PolicyWidenDelta =\n${deltaTs};\n`,
  });

  // SettingsWriteCommand: tagged by layer, so a patch is checked against its own layer's keys. A patch
  // that touches a key with widen gate t3 or t3_citation needs stepUpProof, and one that touches a
  // t3_citation key also needs privilegedGrantRef; whether those prove anything is the write gate's job.
  // The user layer is the reserved scope "_instance"; every other layer names an Id.
  const commandDescription =
    "A write of one settings layer (settings.write.v1); the patch type follows the layer. Human and client identities only. stepUpProof is required when the patch touches a key with widen gate t3 or t3_citation, privilegedGrantRef when it touches a t3_citation key.";
  const cim = new Imports();
  for (const r of ["CommandId", "Id"]) cim.ref(`urn:factory:common:${r}:1`);
  const inLayer = (layer: Layer): Resolved[] => layerKeys.get(layer) ?? [];
  const gated = (layer: Layer, gates: readonly string[]): string[] =>
    inLayer(layer)
      .filter((k) => gates.includes(k.entry.widen_gate))
      .map((k) => k.name);
  const touches = (names: readonly string[]): JsonObject => ({
    type: "object",
    required: ["patch"],
    properties: {
      patch: {
        type: "object",
        anyOf: names.map((n) => ({ type: "object", properties: { [n]: true }, required: [n] })),
      },
    },
  });
  const writeProperties = (layer: Layer) => ({
    expectedRevision: { type: "integer", minimum: 0, maximum: MAX_SAFE },
    patch: { $ref: urn(patchName(layer)) },
    privilegedGrantRef: { $ref: "urn:factory:common:Id:1" },
    stepUpProof: { $ref: "urn:factory:common:Id:1" },
  });
  const proofRules = (layer: Layer): JsonObject[] => {
    const implies = (names: readonly string[], field: string): JsonObject => ({
      anyOf: [{ not: touches(names) }, { type: "object", properties: { [field]: true }, required: [field] }],
    });
    const t3 = gated(layer, ["t3", "t3_citation"]);
    const cited = gated(layer, ["t3_citation"]);
    return [
      ...(t3.length > 0 ? [implies(t3, "stepUpProof")] : []),
      ...(cited.length > 0 ? [implies(cited, "privilegedGrantRef")] : []),
    ];
  };
  const writeTs = (layer: Layer, im: Imports, base: string): string => {
    const patch = im.local(patchName(layer));
    const t3 = gated(layer, ["t3", "t3_citation"]);
    const cited = gated(layer, ["t3_citation"]);
    const forbid = (names: readonly string[]): string =>
      names.length === 0 ? patch : `Forbid<${patch}, ${names.map(lit).join(" | ")}>`;
    const variants = [`{ ${base}; patch: ${forbid(t3)}; privilegedGrantRef?: Id; stepUpProof?: Id }`];
    if (t3.length > cited.length)
      variants.push(`{ ${base}; patch: ${forbid(cited)}; privilegedGrantRef?: Id; stepUpProof: Id }`);
    if (cited.length > 0) variants.push(`{ ${base}; patch: ${patch}; privilegedGrantRef: Id; stepUpProof: Id }`);
    return variants.map((v) => `  | ${v}\n`).join("");
  };
  const commandTs = WRITABLE.map((layer) =>
    writeTs(
      layer,
      cim,
      `commandId: CommandId; layer: ${lit(layer)}; scopeId: ${layer === "user" ? '"_instance"' : "Id"}; expectedRevision: number`,
    ),
  ).join("");
  out.push({
    name: "SettingsWriteCommand",
    module: PATCH_MODULE,
    schema: root("SettingsWriteCommand", commandDescription, {
      type: "object",
      oneOf: WRITABLE.map((layer) => {
        const rules = proofRules(layer);
        return {
          type: "object",
          additionalProperties: false,
          required: ["commandId", "layer", "scopeId", "expectedRevision", "patch"],
          properties: {
            commandId: { $ref: "urn:factory:common:CommandId:1" },
            layer: { const: layer },
            scopeId: layer === "user" ? { const: "_instance" } : { $ref: "urn:factory:common:Id:1" },
            ...writeProperties(layer),
          },
          ...(rules.length > 0 ? { allOf: rules } : {}),
        };
      }),
      discriminator: { propertyName: "layer" },
    }),
    ts:
      `${cim.render("SettingsWriteCommand")}\n` +
      `type Forbid<T, K extends PropertyKey> = Omit<T, K> & { readonly [P in K]?: never };\n\n` +
      `${doc(commandDescription)}export type SettingsWriteCommand =\n${commandTs};\n`,
  });

  for (const [layer, name] of HTTP_WRITES) {
    const im = new Imports();
    im.ref("urn:factory:common:Id:1");
    const variants = writeTs(layer, im, "expectedRevision: number");
    const description = `A revision-checked ${layer} settings update. Proof and grant requirements follow the touched keys.`;
    const rules = proofRules(layer);
    out.push({
      name,
      module: "settings-write",
      schema: root(name, description, {
        $comment: "lifecycle: draft.",
        type: "object",
        additionalProperties: false,
        required: ["expectedRevision", "patch"],
        properties: writeProperties(layer),
        ...(rules.length ? { allOf: rules } : {}),
      }),
      ts:
        `${im.render(name)}\ntype Forbid<T, K extends PropertyKey> = Omit<T, K> & { readonly [P in K]?: never };\n\n` +
        `${doc(description)}export type ${name} =\n${variants};\n`,
    });
  }

  // generated/settings/keys.ts: the runtime metadata, shipped defaults, source selectors and set paths.
  const byId = new Map<string, JsonObject>([
    ...published.map((s): [string, JsonObject] => [String(s.schema.$id), s.schema]),
    ...out.map((s): [string, JsonObject] => [urn(s.name), s.schema]),
  ]);
  const setPaths = collectSetPaths(keys, byId);
  const setKeys = setPaths.flatMap((p) => (p.length === 1 ? [p[0]] : []));
  const templates = keys.filter((k) => k.mapKey !== undefined).map((k) => k.name);
  const fixedDefaults = keys.flatMap((k) =>
    k.mapKey === undefined && k.default !== undefined ? [{ name: k.name, value: k.default }] : [],
  );
  const memberDefaults = keys.flatMap((k) =>
    k.mapKey !== undefined && k.default !== undefined ? [{ name: k.name, value: k.default }] : [],
  );
  const defaultSources = keys.flatMap((k) =>
    k.entry.default_source !== undefined ? [{ name: k.name, source: k.entry.default_source }] : [],
  );

  const metaOf = (k: Resolved): string => {
    const a = k.entry.apply;
    const pts = (p: Points): string => `[${pointsOf(p).map(lit).join(", ")}]`;
    const when = (cs: readonly Condition[]): string =>
      `[${cs.map((c) => `{ key: ${lit(c.key)}, equals: ${lit(c.equals)}, at: ${lit(c.at)} }`).join(", ")}]`;
    const apply =
      typeof a === "string"
        ? `{ at: ${lit(a)} }`
        : "at" in a
          ? `{ at: ${lit(a.at)}, when: ${when(a.when)} }`
          : `{ tighten: ${pts(a.tighten)}${a.loosen === undefined ? "" : `, loosen: ${pts(a.loosen)}`} }`;
    return (
      `  ${lit(k.name)}: { merge: ${lit(k.entry.merge)}, maxLayer: ${lit(k.entry.max_layer)}, ` +
      (k.entry.min_layer === undefined ? "" : `minLayer: ${lit(k.entry.min_layer)}, `) +
      (k.entry.default_source === undefined ? "" : `defaultSource: ${lit(k.entry.default_source)}, `) +
      `widenGate: ${lit(k.entry.widen_gate)}, machineSettable: ${k.entry.machine_settable}, apply: ${apply} },\n`
    );
  };
  const union = (names: readonly string[]): string => (names.length === 0 ? "never" : names.map(lit).join(" | "));
  const meta =
    "// Generated from settings/keys.yaml by the contracts generator; never edit by hand.\n\n" +
    `import type { PolicyWidenDelta } from "../types/settings/PolicyWidenDelta.ts";\n` +
    `import type { SettingsApplyPoint } from "../types/settings/SettingsApplyPoint.ts";\n` +
    `import type { SettingsKey } from "../types/settings/SettingsKey.ts";\n` +
    `import type { SettingsLayer } from "../types/settings/SettingsLayer.ts";\n` +
    WRITABLE.map((l) => `import type { ${patchName(l)} } from "../types/settings/${patchName(l)}.ts";\n`).join("") +
    `import type { SettingsValues } from "../types/settings/SettingsValues.ts";\n` +
    "\n/** Every layer, lowest first. */\n" +
    `export const SETTINGS_LAYERS = [${LAYERS.map(lit).join(", ")}] as const satisfies readonly SettingsLayer[];\n\n` +
    '/** The layers a SettingsWriteCommand may write: every layer but "defaults". */\n' +
    'export type WritableSettingsLayer = Exclude<SettingsLayer, "defaults">;\n\n' +
    "/** A change at any layer (every key optional; null unsets). The wire carries one layer's patch. */\n" +
    'export type { SettingsPatch } from "../types/settings/SettingsPatch.ts";\n\n' +
    "/** The patch type of each writable layer. */\n" +
    `export interface SettingsPatchByLayer {\n${WRITABLE.map((l) => `  ${l}: ${patchName(l)};\n`).join("")}}\n\n` +
    "/** The patch a layer accepts: keys above the layer, and policy keys at machine, are type errors. */\n" +
    "export type SettingsPatchFor<L extends WritableSettingsLayer> = SettingsPatchByLayer[L];\n\n" +
    "/** The policy keys (machine_settable: false); policyHash covers exactly these. */\n" +
    `export type PolicyKey = ${union(policy)};\n\n` +
    "/** The policy keys a project may widen through policy.widen.{ruleId}. */\n" +
    'export type WidenablePolicyKey = PolicyWidenDelta["targetKey"];\n\n' +
    "/** Which external input supplies a key's layer-1 default when the catalogue fixes no value of its own. */\n" +
    `export type SettingsDefaultSource = ${DEFAULT_SOURCES.map(lit).join(" | ")};\n\n` +
    "/** How one key merges across layers, how high it may be set, its step-up gate and when a change applies. */\n" +
    "export interface SettingsKeyMeta {\n" +
    `  readonly merge: ${MERGES.map(lit).join(" | ")};\n` +
    "  readonly maxLayer: WritableSettingsLayer;\n" +
    "  /** The lowest layer that may set the key, when not every layer up to maxLayer may. */\n" +
    "  readonly minLayer?: WritableSettingsLayer;\n" +
    "  /** Which external input supplies the layer-1 default when the catalogue fixes no value of its own. */\n" +
    "  readonly defaultSource?: SettingsDefaultSource;\n" +
    `  readonly widenGate: ${GATES.map(lit).join(" | ")};\n` +
    "  readonly machineSettable: boolean;\n" +
    "  /** Ordered keys apply a tightening and a loosening at their own points; union_deny only tightens. */\n" +
    "  readonly apply:\n" +
    "    | { readonly tighten: readonly SettingsApplyPoint[]; readonly loosen?: readonly SettingsApplyPoint[] }\n" +
    "    | {\n" +
    "        readonly at: SettingsApplyPoint;\n" +
    "        /** The first condition whose key holds `equals` replaces `at` with its own point. */\n" +
    "        readonly when?: readonly { readonly key: SettingsKey; readonly equals: string; readonly at: SettingsApplyPoint }[];\n" +
    "      };\n" +
    "}\n\n" +
    "/** The catalogue's attributes of every key. */\n" +
    `export const settingsKeyMeta = {\n${keys.map(metaOf).join("")}} as const satisfies { readonly [K in SettingsKey]: SettingsKeyMeta };\n\n` +
    "/** Template keys over open parameters, represented as maps in SettingsValues. */\n" +
    `export type TemplateSettingsKey = ${union(templates)};\n\n` +
    "/** The value type of one member entry in a template map key. */\n" +
    "export type SettingsMemberValue<K extends TemplateSettingsKey> = SettingsValues[K][keyof SettingsValues[K]];\n\n" +
    "function deepFreeze<T>(value: T): T {\n" +
    '  if (value !== null && typeof value === "object") {\n' +
    "    Object.freeze(value);\n" +
    "    for (const child of Object.values(value)) deepFreeze(child);\n" +
    "  }\n" +
    "  return value;\n" +
    "}\n\n" +
    "/** Fixed keys (closed parameters expanded) whose layer-1 default is shipped by the catalogue. */\n" +
    `export type FixedDefaultSettingsKey = ${union(fixedDefaults.map((d) => d.name))};\n\n` +
    "/** The catalogue's shipped layer-1 defaults for fixed keys. */\n" +
    `export const settingsDefaults: { readonly [K in FixedDefaultSettingsKey]: SettingsValues[K] } = deepFreeze({\n${fixedDefaults
      .map((d) => `  ${lit(d.name)}: ${JSON.stringify(d.value)},\n`)
      .join("")}});\n\n` +
    "/** Template map keys that declare a per-member default value. */\n" +
    `export type MemberDefaultSettingsKey = ${union(memberDefaults.map((d) => d.name))};\n\n` +
    "/** The catalogue's shipped per-member defaults for template map keys that declare one. */\n" +
    `export const settingsMemberDefaults: { readonly [K in MemberDefaultSettingsKey]: SettingsMemberValue<K> } = deepFreeze({\n${memberDefaults
      .map((d) => `  ${lit(d.name)}: ${JSON.stringify(d.value)},\n`)
      .join("")}});\n\n` +
    "/** Keys whose layer-1 default comes from an external input (host, user, pack or project). */\n" +
    `export type SourcedSettingsKey = ${union(defaultSources.map((d) => d.name))};\n\n` +
    "/** The external input that supplies each sourced key's layer-1 default. */\n" +
    `export const settingsDefaultSources = {\n${defaultSources
      .map((d) => `  ${lit(d.name)}: ${lit(d.source)},\n`)
      .join("")}} as const satisfies { readonly [K in SourcedSettingsKey]: SettingsDefaultSource };\n\n` +
    "/** Top-level keys whose own resolved value is a set (`x-factory-set`). */\n" +
    `export type SetSettingsKey = ${union(setKeys)};\n\n` +
    "/** One step below a SettingsKey along a path to a set-valued array (`x-factory-set`). */\n" +
    "export type SettingsPathStep =\n" +
    "  | string\n" +
    '  | { readonly map: "*" }\n' +
    '  | { readonly items: "*" }\n' +
    "  | { readonly when: string; readonly equals: string };\n\n" +
    "/** Path from SettingsValues to a set-valued array (`x-factory-set`), anchored at its SettingsKey. */\n" +
    "export type SettingsSetPath = readonly [SettingsKey, ...SettingsPathStep[]];\n\n" +
    "/** Every set-valued path in SettingsValues, in catalogue order. */\n" +
    `export const settingsSetPaths = [\n${setPaths
      .map(([head, ...rest]) => `  [${[lit(head), ...rest.map(renderSetStep)].join(", ")}],\n`)
      .join("")}] as const satisfies readonly SettingsSetPath[];\n\n` +
    "/** Cross-key constraints: the value of `key` is never shorter than the value of `atLeast`. */\n" +
    `export const settingsConstraints = [\n${(catalogue.constraints ?? [])
      .map((c) => `  { key: ${lit(c.key)}, atLeast: ${lit(c.at_least)} },\n`)
      .join("")}] as const satisfies readonly { readonly key: SettingsKey; readonly atLeast: SettingsKey }[];\n`;
  return {
    schemas: out,
    files: new Map([["settings/keys.ts", meta]]),
  };
}

// ---------- load ----------

/** What the catalogue adds to the generator: schemas with their own TS, extra files, and findings. */
export interface SettingsSource {
  readonly schemas: readonly Authored[];
  readonly files: ReadonlyMap<string, string>;
  readonly findings: readonly Finding[];
}

const EMPTY: SettingsSource = { schemas: [], files: new Map(), findings: [] };

function readCatalogue(root: string): Catalogue | Finding {
  const doc = parseDocument(readFileSync(join(root, KEYS_FILE), "utf8"), { uniqueKeys: true, prettyErrors: false });
  const error = doc.errors[0];
  if (error !== undefined) {
    return finding("parse", `the YAML does not parse: ${error.message.split("\n")[0] ?? ""}`, "Fix the YAML");
  }
  let aliased = false;
  visit(doc, {
    Alias() {
      aliased = true;
      return visit.BREAK;
    },
  });
  if (aliased) return finding("parse", "the YAML uses an alias (*name)", "Write the value out in full");
  const parsed: unknown = doc.toJS();
  if (!isJson(parsed) || !metaSchema()(parsed)) {
    const first = metaSchema().errors?.[0];
    return finding(
      "meta-schema",
      `${first?.instancePath || "the root"} ${first?.message ?? "is not plain JSON"}`,
      "Fix the file to match scripts/settings-keys.schema.json",
    );
  }
  return parsed;
}

/**
 * Loads `<root>/settings/keys.yaml`, if there is one, against the published form of the authored
 * schemas (`published`), which its ref types and defaults resolve against.
 */
export function loadSettings(root: string, published: readonly Authored[]): SettingsSource {
  if (!existsSync(join(root, KEYS_FILE))) return EMPTY;
  const read = readCatalogue(root);
  if (!("keys" in read)) return { ...EMPTY, findings: [read] };
  const catalogue = read;
  const out: Finding[] = [];
  checkPatterns(catalogue, out);
  for (const e of catalogue.keys) checkEntry(e, catalogue, out);
  const keys = resolveKeys(catalogue, out);

  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k.name)) {
      out.push(finding("key-unique", `${k.name} is declared more than once`, "Keep one entry per key"));
    }
    seen.add(k.name);
  }

  const known = new Set([...published.map((s) => String(s.schema.$id)), ...settingsIds(root)]);
  for (const e of catalogue.keys) {
    for (const ref of refsOf(e.type)) {
      if (!known.has(ref)) {
        out.push(
          finding(
            "ref-unresolved",
            `${e.key} refers to ${ref}, which no schema declares`,
            "Refer to an existing schema's $id",
          ),
        );
      }
    }
  }

  const byName = new Map(keys.map((k) => [k.name, k]));
  for (const k of keys) {
    const a = k.entry.apply;
    if (typeof a === "string" || !("at" in a)) continue;
    for (const c of a.when) {
      const on = byName.get(c.key);
      const t = on?.entry.type;
      const members = t !== undefined && typeof t === "object" && "enum" in t ? t.enum : undefined;
      if (on === undefined || on.mapKey !== undefined || on.entry.pending === true || !members?.includes(c.equals)) {
        out.push(
          finding(
            "apply-condition",
            `${k.name} applies at ${c.at} when ${c.key} is ${c.equals}, but that is not a value of a fixed, published enum key`,
            "Name a fixed enum key of the catalogue and one of its members",
          ),
        );
      }
    }
  }
  for (const c of catalogue.constraints ?? []) {
    const [a, b] = [byName.get(c.key), byName.get(c.at_least)];
    const [ma, mb] = [durationMs(a?.default), durationMs(b?.default)];
    if (
      a === undefined ||
      b === undefined ||
      a.mapKey !== undefined ||
      b.mapKey !== undefined ||
      a.entry.type !== "duration" ||
      b.entry.type !== "duration"
    ) {
      out.push(
        finding(
          "constraint",
          `the constraint ${c.key} >= ${c.at_least} does not name two fixed duration keys`,
          "Name two fixed keys of type duration",
        ),
      );
    } else if (ma !== undefined && mb !== undefined && ma < mb) {
      out.push(
        finding(
          "constraint",
          `the default of ${c.key} (${String(a.default)}) is shorter than the default of ${c.at_least} (${String(b.default)})`,
          "Fix one of the defaults",
        ),
      );
    }
  }
  if (out.length > 0) return { ...EMPTY, findings: out };
  if (!keys.some((k) => k.entry.widenable === true)) {
    const none = finding(
      "widenable",
      "no key is widenable, so PolicyWidenDelta would have no variant",
      "Mark the policy keys a project may widen with widenable: true",
    );
    return { ...EMPTY, findings: [none] };
  }

  // A pending key is checked above but not published: it is not a contract until approved.
  const approved = keys.filter((k) => k.entry.pending !== true);
  const pendingNames = new Set(keys.filter((k) => k.entry.pending === true).map((k) => k.name));
  const { schemas, files } = emit(
    approved,
    {
      ...catalogue,
      constraints: (catalogue.constraints ?? []).filter(
        (c) => !pendingNames.has(c.key) && !pendingNames.has(c.at_least),
      ),
    },
    published,
  );
  const authored: Authored[] = schemas.map((s) => ({
    file: KEYS_FILE,
    family: "settings",
    name: s.name,
    schema: s.schema,
    ts: s.ts,
    ...(s.module === undefined ? {} : { module: s.module }),
  }));

  // Every default validates against its key's own type.
  const ajv = new Ajv2020({ strict: true, allErrors: true, discriminator: true, formats });
  for (const keyword of [...ANNOTATIONS, "x-extensible-enum"]) ajv.addKeyword(keyword);
  for (const s of [...published, ...authored]) ajv.addSchema(s.schema, String(s.schema.$id));
  for (const k of keys) {
    if (k.default === undefined) continue;
    const validate = ajv.compile(schemaOf(k.entry.type));
    if (!validate(k.default)) {
      const first = validate.errors?.[0];
      out.push(
        finding(
          "default-type",
          `the default of ${k.name} does not match its type: ${first?.instancePath || "/"} ${first?.message ?? ""}`,
          "Fix the default or the type",
        ),
      );
    }
  }
  if (out.length > 0) return { ...EMPTY, findings: out };
  for (const { name, schema } of authored)
    files.set(`schemas/settings/${name}.schema.json`, `${JSON.stringify(schema, null, 2)}\n`);
  return { schemas: authored, files, findings: [] };
}

/** The finding the `settings` check gives while the profile has findings. */
export function settingsBlocked(): Finding {
  return finding(
    "blocked",
    "the catalogue cannot be checked while the profile has findings",
    "Fix the profile findings first",
  );
}
