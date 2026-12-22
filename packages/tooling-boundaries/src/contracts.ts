import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parseDocument } from "yaml";
import { type CharterFrontMatter, contractId, isProvisional, validCharters } from "./charter.ts";
import type { Finding, Rule } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C6: contract integrity. Every Temporal contract a charter names is declared in
 * `contracts` (`documents/catalogue.json`) with the kind
 * the charter uses it as; each has one implementer, the feature its declaration names;
 * callers and receivers agree both ways between declarations and charters; and every
 * input is a closed shape, never a generic envelope.
 */

/** Where the declarations live in the contracts unit, one folder per kind. */
export const TEMPORAL_DIR = "temporal";
const SCHEMAS_DIR = "schemas";

type Kind = "activity" | "child" | "signal" | "update";
const FOLDERS: Readonly<Record<string, Kind>> = {
  activities: "activity",
  children: "child",
  signals: "signal",
  updates: "update",
};

interface Declaration {
  readonly id: string;
  readonly kind: Kind;
  /** `control` or `host` for an activity, `workflow` for a child; none for signals and Updates. */
  readonly execution: string | undefined;
  /** The implementing feature, by name. */
  readonly owner: string;
  /** `<family>.<WorkflowType>` or `<family>.dispatcher`. */
  readonly callers: readonly string[];
  /** `<family>.<WorkflowType>`: the workflows a signal or Update is delivered to. */
  readonly receivers: readonly string[];
  /** The input schema's `$id`. */
  readonly input: string;
  readonly file: string;
}

const CONTRACT = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)+\.v[1-9][0-9]*$/;
const PARTY = /^[a-z][A-Za-z0-9]*\.(dispatcher|[A-Z][A-Za-z0-9]*)$/;
const FEATURE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** `human-desk` → `humanDesk`: the family prefix of a feature's callers and receivers. */
export const familyOf = (feature: string): string => feature.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

const unitOf = (family: string): string => family.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Fails on a symlink, so nothing is read through one. */
function refuseLink(root: string, rel: string): void {
  if (lstatSync(join(root, rel)).isSymbolicLink())
    throw new Unreadable(rel, "is a symlink; declarations are read only from real files");
}

class Unreadable extends Error {
  readonly file: string;
  constructor(file: string, why: string) {
    super(why);
    this.file = file;
  }
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function yamlDocument(root: string, rel: string) {
  refuseLink(root, rel);
  const doc = parseDocument(readFileSync(join(root, rel), "utf8"), { uniqueKeys: true });
  if (doc.errors.length > 0)
    throw new Unreadable(rel, `is not valid YAML: ${doc.errors[0]?.message.split("\n")[0] ?? ""}`);
  return doc;
}

function readYaml(root: string, rel: string): unknown {
  return yamlDocument(root, rel).toJS();
}

const OBLIGATIONS = "packages/tooling-boundaries/pending.yaml";
type Side = "implementer" | "caller" | "receiver";

function readObligations(root: string): Set<string> {
  const entries = new Set<string>();
  if (!lstatSync(join(root, OBLIGATIONS), { throwIfNoEntry: false })) return entries;
  const doc = yamlDocument(root, OBLIGATIONS);
  if (doc.warnings.length) throw new Unreadable(OBLIGATIONS, doc.warnings[0]?.message ?? "invalid YAML");
  const data: unknown = doc.toJS({ mapAsMap: true, maxAliasCount: 0 });
  const isMapping = (value: unknown): value is Map<unknown, unknown> => value instanceof Map;
  if (!isMapping(data)) throw new Unreadable(OBLIGATIONS, "expected a mapping from unit names to contract obligations");
  for (const [unit, sides] of data) {
    if (typeof unit !== "string" || !FEATURE.test(unit) || !isMapping(sides) || !sides.size)
      throw new Unreadable(OBLIGATIONS, `invalid unit or empty obligations for ${String(unit)}`);
    for (const [side, ids] of sides) {
      if (side !== "implementer" && side !== "caller" && side !== "receiver")
        throw new Unreadable(OBLIGATIONS, `unknown side ${String(side)} for ${unit}`);
      if (!isStrings(ids) || !ids.length || !ids.every((id) => CONTRACT.test(id)))
        throw new Unreadable(OBLIGATIONS, `expected a nonempty list of contract IDs for ${unit} ${side}`);
      for (const id of ids) {
        const key = `${unit} ${side} ${id}`;
        if (entries.has(key)) throw new Unreadable(OBLIGATIONS, `duplicate obligation ${key}`);
        entries.add(key);
      }
    }
  }
  return entries;
}

/** One declaration file, its fields checked for the shape C6 reads. */
function readDeclaration(data: unknown, rel: string, folderKind?: Kind): Declaration {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Unreadable(rel, "is not a mapping");
  const get = (key: string): unknown => Reflect.get(data, key);
  const id = get("id");
  const fail = (why: string): never => {
    throw new Unreadable(rel, why);
  };
  if (typeof id !== "string" || !CONTRACT.test(id)) fail("has no id of the form <family>.<operation>.v<major>");
  if (folderKind !== undefined && `${String(id)}.yaml` !== rel.split("/").at(-1))
    fail(`declares ${String(id)} but is not named after it`);
  const kind = get("kind");
  if (kind !== "activity" && kind !== "child" && kind !== "signal" && kind !== "update")
    throw new Unreadable(rel, "has an unknown declaration kind");
  if (folderKind !== undefined && kind !== folderKind) fail(`declares kind ${kind} in the ${folderKind} folder`);
  const execution = get("execution");
  const expected: readonly unknown[] =
    kind === "activity" ? ["control", "host"] : kind === "child" ? ["workflow"] : [undefined];
  if (!expected.includes(execution))
    fail(
      `has execution ${JSON.stringify(execution)}; a ${kind} takes ${expected.map((e) => e ?? "none").join(" or ")}`,
    );
  const owner = get("owner");
  if (typeof owner !== "string" || !FEATURE.test(owner)) fail("names no implementing feature as owner");
  const callers = get("callers");
  if (!isStrings(callers) || callers.length === 0 || !callers.every((c) => PARTY.test(c)))
    fail("lists no callers, or one that is not <family>.<WorkflowType> or <family>.dispatcher");
  const rawReceivers = get("receivers");
  const receivers = rawReceivers === undefined ? [] : rawReceivers;
  const receiving = kind === "signal" || kind === "update";
  if (!isStrings(receivers) || !receivers.every((r) => PARTY.test(r) && !r.endsWith(".dispatcher")))
    fail("has a receiver that is not <family>.<WorkflowType>");
  if (receiving !== (isStrings(receivers) && receivers.length > 0))
    fail(receiving ? `is a ${kind} with no receivers` : `is a ${kind}, which has no receivers`);
  const input = get("input");
  if (typeof input !== "string" || input === "") fail("names no input schema");
  return {
    id: String(id),
    kind,
    execution: typeof execution === "string" ? execution : undefined,
    owner: String(owner),
    callers: isStrings(callers) ? callers : [],
    receivers: isStrings(receivers) ? receivers : [],
    input: String(input),
    file: rel,
  };
}

/** Every file under a folder by path from the root; a symlink, file or folder, is refused before it is read. */
function filesUnder(root: string, dir: string): string[] {
  const files: string[] = [];
  const walk = (rel: string): void => {
    refuseLink(root, rel);
    if (lstatSync(join(root, rel)).isDirectory())
      for (const entry of readdirSync(join(root, rel)).sort()) walk(`${rel}/${entry}`);
    else files.push(rel);
  };
  walk(dir);
  return files;
}

function readJson(root: string, file: string): unknown {
  if (!lstatSync(join(root, file), { throwIfNoEntry: false })?.isFile())
    throw new Unreadable(file, "is missing or not a regular file");
  try {
    return JSON.parse(readFileSync(join(root, file), "utf8"));
  } catch {
    throw new Unreadable(file, "cannot be read as JSON");
  }
}

function catalogue(root: string, file: string): { declarations: Map<string, Declaration>; pending: string[] } {
  const data = readJson(root, file);
  if (typeof data !== "object" || data === null || Reflect.get(data, "version") !== 1)
    throw new Unreadable(file, "is not a version 1 catalogue");
  const pending: unknown = Reflect.get(data, "pending");
  if (!isStrings(pending) || pending.some((name) => !CONTRACT.test(`${name}.v1`) || CONTRACT.test(name)))
    throw new Unreadable(file, "has no valid list of pending Temporal names");
  const entries: unknown = Reflect.get(data, "declarations");
  if (!Array.isArray(entries) || entries.length === 0) throw new Unreadable(file, "holds no declarations");
  const declarations = new Map<string, Declaration>();
  for (const entry of entries) {
    const declaration = readDeclaration(entry, file);
    if (declarations.has(declaration.id)) throw new Unreadable(file, `declares ${declaration.id} again`);
    if (pending.includes(declaration.id.replace(/\.v\d+$/, "")))
      throw new Unreadable(file, `declares ${declaration.id} while its name is pending`);
    declarations.set(declaration.id, declaration);
  }
  return { declarations, pending };
}

/** The declarations of the contracts unit, by id. A folder that exists but holds none is unreadable. */
function readDeclarations(root: string, contracts: Unit): Map<string, Declaration> {
  const declarations = new Map<string, Declaration>();
  const dir = `${contracts.dir}/${TEMPORAL_DIR}`;
  if (lstatSync(join(root, dir), { throwIfNoEntry: false }) === undefined) return declarations;
  for (const file of filesUnder(root, dir)) {
    const [folder, ...rest] = file.slice(dir.length + 1).split("/");
    const kind = folder === undefined ? undefined : FOLDERS[folder];
    if (kind === undefined || rest.length !== 1 || extname(file) !== ".yaml")
      throw new Unreadable(file, `is not ${dir}/{activities,children,signals,updates}/<id>.yaml`);
    const declaration = readDeclaration(readYaml(root, file), file, kind);
    const twin = declarations.get(declaration.id);
    if (twin !== undefined) throw new Unreadable(file, `declares ${declaration.id} again (also ${twin.file})`);
    declarations.set(declaration.id, declaration);
  }
  if (declarations.size === 0) throw new Unreadable(dir, "holds no declarations");
  return declarations;
}

/** Every schema of the contracts unit, by `$id`. */
function readSchemas(root: string, contracts: Unit): Map<string, unknown> {
  const schemas = new Map<string, unknown>();
  const load = (path: string, suffix: string, read: (root: string, file: string) => unknown): void => {
    let dir = contracts.dir;
    for (const segment of path.split("/")) {
      dir += `/${segment}`;
      const stat = lstatSync(join(root, dir), { throwIfNoEntry: false });
      if (stat === undefined) return;
      if (!stat.isDirectory()) throw new Unreadable(dir, "is not a real directory");
    }
    for (const file of filesUnder(root, dir)) {
      if (!file.endsWith(suffix)) throw new Unreadable(file, `is not a ${suffix} file`);
      const schema = read(root, file);
      const id: unknown = typeof schema === "object" && schema !== null ? Reflect.get(schema, "$id") : undefined;
      if (typeof id !== "string" || !id) throw new Unreadable(file, "has no string $id");
      if (schemas.has(id)) throw new Unreadable(file, `repeats the schema id ${id}`);
      schemas.set(id, schema);
    }
  };
  load(SCHEMAS_DIR, ".schema.yaml", readYaml);
  load("generated/schemas/settings", ".schema.json", readJson);
  return schemas;
}

/** Keys that only annotate a schema. */
const ANNOTATIONS = new Set([
  "$schema",
  "$id",
  "$comment",
  "title",
  "description",
  "examples",
  "default",
  "deprecated",
]);
const MAX_DEPTH = 16;
/** The scalar types of JSON Schema. */
const SCALARS: ReadonlySet<string> = new Set(["string", "number", "integer", "boolean", "null"]);
/** Keys of a closed object. */
const OBJECT_KEYS = new Set([
  "type",
  "additionalProperties",
  "properties",
  "required",
  "allOf",
  "oneOf",
  "anyOf",
  "discriminator",
]);
/** Keys that change what a schema accepts in ways C6 does not follow. */
const UNREAD = [
  "not",
  "if",
  "then",
  "else",
  "dependencies",
  "dependentSchemas",
  "unevaluatedProperties",
  "prefixItems",
  "additionalItems",
  "contains",
  "unevaluatedItems",
  "x-factory-generic",
];
/** Extension keys that only annotate; the map and generic markers change the shape. */
const isAnnotation = (key: string): boolean =>
  ANNOTATIONS.has(key) || (key.startsWith("x-") && key !== "x-factory-map" && key !== "x-factory-generic");

/** The `type` of a schema as a list; undefined when absent, or not a string or list of strings. */
function schemaTypes(schema: object): readonly string[] | undefined {
  const type: unknown = Reflect.get(schema, "type");
  if (typeof type === "string") return [type];
  return Array.isArray(type) && type.every((t) => typeof t === "string") ? type : undefined;
}

/**
 * Why a schema is not a closed shape, or undefined when it is. At the root: a closed object
 * (`additionalProperties: false`, at least one property, every property closed), a `$ref` to one,
 * or a `oneOf`/`anyOf` of them (a `discriminator` beside it is fine). Below the root, also a
 * scalar (a `type` other than object or array, a `const` or an `enum`), an array whose `items`
 * is closed, and a declared map (`x-factory-map` with a `key`, its values closed). A root map,
 * a generic, and anything C6 does not follow count as open. What stands beside a closed shape only
 * narrows it, so a closed object may have a `$ref` or a union beside it.
 */
function openness(
  schema: unknown,
  schemas: ReadonlyMap<string, unknown>,
  depth: number,
  root: boolean,
): string | undefined {
  if (depth > MAX_DEPTH) return "nests too deep to read";
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) return "accepts any value";
  const get = (key: string): unknown => Reflect.get(schema, key);
  const keys = Object.keys(schema).filter((key) => !isAnnotation(key));
  // These constraints only narrow a shape. Follow the closed base even when a write
  // command adds proof requirements or a layer limits the keys of a referenced patch.
  const ref = get("$ref");
  const map = get("x-factory-map");
  const names = get("propertyNames");
  const patterns = get("patternProperties");
  if (
    get("allOf") !== undefined &&
    (get("type") !== "object" || get("additionalProperties") !== false || !Array.isArray(get("allOf")))
  )
    return "uses allOf without a closed object";
  if (patterns !== undefined && map === undefined) return "uses patternProperties outside a declared map";
  const unread = keys.filter((key) => UNREAD.includes(key));
  if (unread.length > 0) return `uses ${unread.join(", ")}, which C6 cannot read`;
  if (ref !== undefined) {
    const restrictedKeys =
      get("type") === "object" &&
      typeof names === "object" &&
      names !== null &&
      isStrings(Reflect.get(names, "enum")) &&
      keys.every((key) => ["$ref", "type", "propertyNames"].includes(key));
    const narrowed =
      get("type") === "object" &&
      get("additionalProperties") === false &&
      keys.every((key) => ["$ref", "type", "additionalProperties", "properties"].includes(key));
    if (typeof ref !== "string" || (keys.length !== 1 && !restrictedKeys && !narrowed))
      return "has a $ref beside other keys, which C6 cannot read";
    const target = schemas.get(ref);
    return target === undefined
      ? `refers to ${ref}, which no schema declares`
      : openness(target, schemas, depth + 1, root);
  }
  if (names !== undefined) return "uses propertyNames without a referenced object";
  const closedObject = get("additionalProperties") === false && get("properties") !== undefined;
  for (const union of ["oneOf", "anyOf"]) {
    const branches = get(union);
    if (branches === undefined || closedObject) continue;
    if (!Array.isArray(branches) || !keys.every((key) => [union, "type", "discriminator"].includes(key)))
      return `has a ${union} beside other keys, which C6 cannot read`;
    if (branches.length === 0) return `has an empty ${union}`;
    for (const branch of branches) {
      const why = openness(branch, schemas, depth + 1, root);
      if (why !== undefined) return why;
    }
    return undefined;
  }
  const types = schemaTypes(schema);
  if (map !== undefined) {
    if (root) return "is a map, a generic envelope";
    if (types === undefined || types.length !== 1 || types[0] !== "object") return "is a map without type: object";
    if (keys.some((key) => !["type", "x-factory-map", "additionalProperties", "patternProperties"].includes(key)))
      return "is a map with unsupported sibling keys";
    const key: unknown = typeof map === "object" && map !== null ? Reflect.get(map, "key") : undefined;
    if (typeof key !== "string") return "is a map without a declared key";
    let value = get("additionalProperties");
    if (patterns !== undefined) {
      if (
        value !== false ||
        typeof patterns !== "object" ||
        patterns === null ||
        Array.isArray(patterns) ||
        Object.keys(patterns).length !== 1 ||
        !Object.hasOwn(patterns, key)
      )
        return "is a map without exactly one matching key pattern and additionalProperties: false";
      value = Reflect.get(patterns, key);
    }
    const values = openness(value, schemas, depth + 1, false);
    return values === undefined ? undefined : `is a map whose values ${values}`;
  }
  if (types?.includes("object") === true || "properties" in schema || "additionalProperties" in schema) {
    if (
      types === undefined ||
      !types.every((t) => t === "object" || (t === "null" && !root)) ||
      get("additionalProperties") !== false
    )
      return "is not an object with additionalProperties: false";
    const other = keys.filter((key) => !OBJECT_KEYS.has(key));
    if (other.length > 0) return `uses ${other.join(", ")}, which C6 cannot read`;
    const properties = get("properties");
    if (typeof properties !== "object" || properties === null || Object.keys(properties).length === 0)
      return "has no properties";
    for (const [name, property] of Object.entries(properties)) {
      const why = openness(property, schemas, depth + 1, false);
      if (why !== undefined && !everyBranchCloses(schema, name, schemas, depth + 1))
        return `has a property ${name} that ${why}`;
    }
    return undefined;
  }
  if (root) return "is not an object with additionalProperties: false";
  if (types?.includes("array") === true || "items" in schema) {
    if (types === undefined || !types.every((t) => t === "array" || t === "null"))
      return "mixes arrays with other types";
    const items = openness(get("items"), schemas, depth + 1, false);
    return items === undefined ? undefined : `has items that ${items}`;
  }
  if (types !== undefined && types.length > 0) {
    const unknown = types.filter((t) => !SCALARS.has(t));
    return unknown.length === 0 ? undefined : `has the type ${unknown.join(", ")}, which JSON Schema does not define`;
  }
  if (get("const") !== undefined || Array.isArray(get("enum"))) return undefined;
  return "accepts any value";
}

/** Whether a union beside the properties gives the property a closed schema in every branch. */
function everyBranchCloses(
  schema: object,
  name: string,
  schemas: ReadonlyMap<string, unknown>,
  depth: number,
): boolean {
  if (depth > MAX_DEPTH) return false;
  return ["oneOf", "anyOf"].some((union) => {
    const branches: unknown = Reflect.get(schema, union);
    return (
      Array.isArray(branches) &&
      branches.length > 0 &&
      branches.every((branch: unknown) => {
        if (typeof branch !== "object" || branch === null) return false;
        const properties: unknown = Reflect.get(branch, "properties");
        const property: unknown =
          typeof properties === "object" && properties !== null && Object.hasOwn(properties, name)
            ? Reflect.get(properties, name)
            : undefined;
        return (
          (property !== undefined && openness(property, schemas, depth + 1, false) === undefined) ||
          everyBranchCloses(branch, name, schemas, depth + 1)
        );
      })
    );
  });
}

/** What a charter field expects of the contracts it names. */
interface Use {
  readonly field: string;
  readonly kinds: readonly Kind[];
  readonly execution?: string;
  /** How the feature takes part: calling as a workflow, dispatching as a handler, receiving, or implementing. */
  readonly role: "call" | "dispatch" | "receive" | "implement";
}

const USES: readonly (readonly [(c: CharterFrontMatter) => readonly string[] | undefined, Use])[] = [
  [
    (c) => zone(c.workflow)?.calls?.activities,
    { field: "workflow.calls.activities", kinds: ["activity"], role: "call" },
  ],
  [(c) => zone(c.workflow)?.calls?.children, { field: "workflow.calls.children", kinds: ["child"], role: "call" }],
  [(c) => zone(c.workflow)?.calls?.signals, { field: "workflow.calls.signals", kinds: ["signal"], role: "call" }],
  [(c) => zone(c.workflow)?.calls?.cancels, { field: "workflow.calls.cancels", kinds: ["child"], role: "call" }],
  [
    (c) => zone(c.workflow)?.receives?.signals,
    { field: "workflow.receives.signals", kinds: ["signal"], role: "receive" },
  ],
  [
    (c) => zone(c.workflow)?.receives?.updates,
    { field: "workflow.receives.updates", kinds: ["update"], role: "receive" },
  ],
  [
    (c) => zone(c.activities)?.implements,
    { field: "activities.implements", kinds: ["activity"], execution: "control", role: "implement" },
  ],
  [
    (c) => zone(c.host_activities)?.implements,
    { field: "host_activities.implements", kinds: ["activity"], execution: "host", role: "implement" },
  ],
  [(c) => zone(c.api)?.dispatches, { field: "api.dispatches", kinds: ["signal", "update"], role: "dispatch" }],
];

function zone<T>(value: T | "none" | undefined): T | undefined {
  return value === undefined || value === "none" ? undefined : value;
}

/** The workflow types a charter's zone defines. */
const typesOf = (charter: CharterFrontMatter): readonly string[] => zone(charter.workflow)?.types ?? [];

export interface Conformance {
  readonly features: readonly { readonly name: string; readonly rules: readonly Rule[] }[];
  readonly pending: readonly string[];
  readonly pendingObligations: readonly string[];
}

/** The C6 findings for the workspace. */
export function checkContracts(
  root: string,
  units: readonly Unit[],
): { findings: Finding[]; conformance?: Conformance } {
  const findings: Finding[] = [];
  const failures = new Map<string, Set<Rule>>();
  const add = (rule: Rule, file: string, detail: string, affected: readonly string[] = [file]): void => {
    for (const key of affected) failures.get(key)?.add(rule);
    findings.push({ check: "C6", rule, file, detail });
  };
  const charters = validCharters(root, units);
  const contracts = units.find((unit) => unit.placement.ok && unit.placement.kind === "contracts");
  let declarations: Map<string, Declaration>;
  let pending: readonly string[] | undefined;
  let schemas: Map<string, unknown>;
  let obligations: Set<string>;
  try {
    if (contracts === undefined) throw new Unreadable("packages/contracts", "is missing the contracts unit");
    const documents = `${contracts.dir}/documents`;
    const stat = lstatSync(join(root, documents), { throwIfNoEntry: false });
    if (
      stat === undefined &&
      contracts.manifest.name === "@fixture/contracts" &&
      contracts.manifest.sourceOnlyFixture
    ) {
      declarations = readDeclarations(root, contracts);
    } else {
      if (!stat?.isDirectory()) throw new Unreadable(documents, "is missing or not a real directory");
      const file = `${documents}/catalogue.json`;
      ({ declarations, pending } = catalogue(root, file));
      // Compare just the fields C6 uses when the source is available. Contracts checks full freshness.
      const source = readDeclarations(root, contracts);
      if (
        source.size > 0 &&
        (source.size !== declarations.size ||
          [...source].some(([id, entry]) => !isDeepStrictEqual({ ...entry, file }, declarations.get(id))))
      )
        throw new Unreadable(file, "is stale against the Temporal declarations");
    }
    schemas = readSchemas(root, contracts);
    obligations = readObligations(root);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    add("contracts-unreadable", error.file, `${error.message}, so C6 cannot check the contracts. Fix it`);
    return { findings };
  }

  const features = units.flatMap((unit) => {
    const charter = charters.get(unit.dir);
    return unit.placement.ok && unit.placement.kind === "feature" && charter !== undefined
      ? [{ unit, charter, name: unit.placement.name, family: familyOf(unit.placement.name) }]
      : [];
  });
  for (const feature of features) failures.set(`${feature.unit.dir}/CHARTER.md`, new Set());
  const byFamily = new Map(features.map((f) => [f.family, f] as const));
  for (const feature of features) {
    const holder = byFamily.get(feature.family);
    if (holder !== undefined && holder !== feature)
      add(
        "contracts-unreadable",
        `${feature.unit.dir}/CHARTER.md`,
        `${feature.name} and ${holder.name} both name the family ${feature.family}, so C6 cannot tell their callers apart. Rename one`,
        [`${feature.unit.dir}/CHARTER.md`, `${holder.unit.dir}/CHARTER.md`],
      );
  }
  const byName = new Map(features.map((f) => [f.name, f] as const));
  const partyFiles = (...names: string[]): string[] =>
    names.flatMap((name) => {
      const feature = byName.get(name);
      return feature === undefined ? [] : [`${feature.unit.dir}/CHARTER.md`];
    });
  // Charter → declaration: every name declared, of the right kind, with this feature among its parties.
  const implementers = new Map<string, Set<string>>();
  const claim = (id: string, feature: string): void => {
    implementers.set(id, new Set([...(implementers.get(id) ?? []), feature]));
  };
  for (const { unit, charter, name, family } of features) {
    const file = `${unit.dir}/CHARTER.md`;
    const workflows = typesOf(charter).map((type) => `${family}.${type}`);
    for (const type of typesOf(charter)) {
      for (const child of declarations.values())
        if (child.kind === "child" && child.id.split(".").at(-2) === type) claim(child.id, name);
    }
    for (const [names, use] of USES) {
      for (const written of names(charter) ?? []) {
        const id = contractId(written);
        const declaration = declarations.get(id);
        if (isProvisional(written) || declaration === undefined) {
          add(
            "provisional-name",
            file,
            declaration !== undefined
              ? `${use.field} marks ${id} provisional, but contracts declares it now. Drop the (p) mark`
              : `${use.field} names ${id}, which contracts does not declare${isProvisional(written) ? " (it is marked provisional)" : ""}. Declare it in contracts, or drop it from the charter`,
          );
          continue;
        }
        // The feature means to implement or receive it, whatever the kind: count it, so a wrong
        // kind is reported once, as a kind mismatch, and not also as a missing implementer.
        if (use.role === "implement" || use.role === "receive") claim(id, name);
        if (
          !use.kinds.includes(declaration.kind) ||
          (use.execution !== undefined && declaration.execution !== use.execution)
        ) {
          const what =
            declaration.kind === "activity" ? `a ${declaration.execution} activity` : `a ${declaration.kind}`;
          add(
            "contract-kind-mismatch",
            file,
            `${use.field} names ${id}, which is ${what}. Move it to the field for its kind, or fix the declaration`,
          );
          continue;
        }
        if (use.role === "call" && !workflows.some((w) => declaration.callers.includes(w)))
          add(
            "caller-not-authorized",
            file,
            `${use.field} names ${id}, whose callers (${declaration.callers.join(", ")}) include none of this zone's workflows (${workflows.join(", ") || "none declared in workflow.types"}). Add the caller to the declaration, or drop the call`,
          );
        if (use.role === "dispatch" && !declaration.callers.includes(`${family}.dispatcher`))
          add(
            "caller-not-authorized",
            file,
            `${use.field} names ${id}, whose callers (${declaration.callers.join(", ")}) do not include ${family}.dispatcher. Add it to the declaration, or drop the dispatch`,
          );
        if (use.role === "receive" && !workflows.some((w) => declaration.receivers.includes(w)))
          add(
            "receiver-mismatch",
            file,
            `${use.field} names ${id}, whose receivers (${declaration.receivers.join(", ")}) include none of this zone's workflows (${workflows.join(", ") || "none declared in workflow.types"}). Add the receiver to the declaration, or drop it`,
          );
      }
    }
  }

  // Match only unmet catalogue obligations. A broken declaration still gets its own finding.
  const outstanding = new Set<string>();
  const listed = (unit: string, side: Side, id: string): boolean => {
    const key = `${unit} ${side} ${id}`;
    if (!obligations.has(key)) return false;
    outstanding.add(key);
    return true;
  };

  // Declaration → charters: one implementer, the owner, and every declared caller and receiver.
  for (const declaration of declarations.values()) {
    const { id, file, owner } = declaration;
    const claimed = [...(implementers.get(id) ?? [])].sort();
    const pendingOwner = (claimed.length !== 1 || claimed[0] !== owner) && listed(owner, "implementer", id);
    if (claimed.length > 1)
      add(
        "two-implementers",
        file,
        `${id} is implemented by ${claimed.join(" and ")}. Keep it in ${owner} only`,
        partyFiles(...claimed, owner),
      );
    else if (claimed.length === 1 && claimed[0] !== owner)
      add(
        "wrong-implementer",
        file,
        `${id} is implemented by ${claimed[0]} but declared for ${owner}. Move the implementation, or fix the owner`,
        partyFiles(...claimed, owner),
      );
    else if (claimed.length === 0 && !pendingOwner)
      add(
        "wrong-implementer",
        file,
        `${id} is declared for ${owner}, but packages/feature-${owner}/CHARTER.md does not ${declaration.kind === "activity" ? `implement it in ${declaration.execution === "host" ? "host_activities" : "activities"}.implements` : declaration.kind === "child" ? `define ${id.split(".").at(-2)} in workflow.types` : "receive it in workflow.receives"}. Declare it there, or fix the owner`,
        partyFiles(owner),
      );

    for (const caller of declaration.callers) {
      const [family = "", party = ""] = caller.split(".");
      const feature = byFamily.get(family);
      const unit = feature?.name ?? unitOf(family);
      const calls = zone(feature?.charter.workflow)?.calls;
      const lists: Readonly<Record<Kind, readonly string[]>> = {
        activity: calls?.activities ?? [],
        child: [...(calls?.children ?? []), ...(calls?.cancels ?? [])],
        signal: calls?.signals ?? [],
        update: [],
      };
      const dispatch = party === "dispatcher";
      const names = dispatch ? (zone(feature?.charter.api)?.dispatches ?? []) : lists[declaration.kind];
      const callsContract = names.map(contractId).includes(id);
      if (callsContract && (dispatch || (feature && typesOf(feature.charter).includes(party)))) continue;
      const pendingCall = listed(unit, "caller", id);
      const validKind = dispatch
        ? declaration.kind === "signal" || declaration.kind === "update"
        : declaration.kind !== "update";
      if (!callsContract && validKind && pendingCall) continue;
      add(
        "undeclared-caller",
        file,
        `${id} lists the caller ${caller}, but packages/feature-${unit}/CHARTER.md does not declare that call (${dispatch ? "api.dispatches sends only signals and Updates" : declaration.kind === "update" ? "only a dispatcher sends an Update: api.dispatches" : "workflow.types and workflow.calls"}). Declare it there, or drop the caller`,
        partyFiles(unit),
      );
    }
    for (const receiver of declaration.receivers) {
      const [family = "", type = ""] = receiver.split(".");
      const feature = byFamily.get(family);
      const unit = feature?.name ?? unitOf(family);
      const receives = zone(feature?.charter.workflow)?.receives;
      const list = declaration.kind === "update" ? receives?.updates : receives?.signals;
      const receivesContract = (list ?? []).map(contractId).includes(id);
      if (receivesContract && feature && typesOf(feature.charter).includes(type)) continue;
      const pendingReceive = listed(unit, "receiver", id);
      if (!receivesContract && pendingReceive) continue;
      add(
        "receiver-mismatch",
        file,
        `${id} lists the receiver ${receiver}, but packages/feature-${unit}/CHARTER.md does not receive it (workflow.types and workflow.receives). Declare it there, or drop the receiver`,
        partyFiles(unit),
      );
    }

    const schema = schemas.get(declaration.input);
    const open =
      schema === undefined
        ? `is ${declaration.input}, which no schema in contracts declares`
        : openness(schema, schemas, 0, true);
    if (open !== undefined)
      add(
        "open-input",
        file,
        `the input of ${id} ${schema === undefined ? open : `(${declaration.input}) ${open}`}. Give it a closed object: additionalProperties: false and a schema for every property`,
        partyFiles(declaration.owner),
      );
  }
  for (const key of obligations)
    if (!outstanding.has(key))
      add("stale-obligation", OBLIGATIONS, `${key} is already met or absent from the catalogue. Remove the entry`);
  return {
    findings,
    conformance: {
      features: features.map(({ unit, name }) => ({
        name,
        rules: [...(failures.get(`${unit.dir}/CHARTER.md`) ?? [])].sort(),
      })),
      pending: pending ?? [],
      pendingObligations: [...outstanding].sort(),
    },
  };
}
