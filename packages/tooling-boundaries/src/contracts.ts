import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { parseDocument } from "yaml";
import { type CharterFrontMatter, contractId, isProvisional, validCharters } from "./charter.ts";
import type { Finding, Rule } from "./checks.ts";
import type { Unit } from "./workspace.ts";

/**
 * C6: contract integrity. Every Temporal contract a charter names is declared in
 * `contracts` (`temporal/{activities,children,signals,updates}/<id>.yaml`) with the kind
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

function readYaml(root: string, rel: string): unknown {
  refuseLink(root, rel);
  const doc = parseDocument(readFileSync(join(root, rel), "utf8"), { uniqueKeys: true });
  if (doc.errors.length > 0)
    throw new Unreadable(rel, `is not valid YAML: ${doc.errors[0]?.message.split("\n")[0] ?? ""}`);
  return doc.toJS();
}

/** One declaration file, its fields checked for the shape C6 reads. */
function readDeclaration(root: string, rel: string, kind: Kind): Declaration {
  const data = readYaml(root, rel);
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Unreadable(rel, "is not a mapping");
  const get = (key: string): unknown => Reflect.get(data, key);
  const id = get("id");
  const fail = (why: string): never => {
    throw new Unreadable(rel, why);
  };
  if (typeof id !== "string" || !CONTRACT.test(id)) fail("has no id of the form <family>.<operation>.v<major>");
  if (`${String(id)}.yaml` !== rel.split("/").at(-1)) fail(`declares ${String(id)} but is not named after it`);
  if (get("kind") !== kind) fail(`declares kind ${JSON.stringify(get("kind"))} in the ${kind} folder`);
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
  const receivers = get("receivers") ?? [];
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

/** The declarations of the contracts unit, by id. A folder that exists but holds none is unreadable. */
function readDeclarations(root: string, contracts: Unit | undefined): Map<string, Declaration> {
  const declarations = new Map<string, Declaration>();
  if (contracts === undefined) return declarations;
  const dir = `${contracts.dir}/${TEMPORAL_DIR}`;
  if (lstatSync(join(root, dir), { throwIfNoEntry: false }) === undefined) return declarations;
  for (const file of filesUnder(root, dir)) {
    const [folder, ...rest] = file.slice(dir.length + 1).split("/");
    const kind = folder === undefined ? undefined : FOLDERS[folder];
    if (kind === undefined || rest.length !== 1 || extname(file) !== ".yaml")
      throw new Unreadable(file, `is not ${dir}/{activities,children,signals,updates}/<id>.yaml`);
    const declaration = readDeclaration(root, file, kind);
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
  const dir = `${contracts.dir}/${SCHEMAS_DIR}`;
  if (lstatSync(join(root, dir), { throwIfNoEntry: false }) === undefined) return schemas;
  for (const file of filesUnder(root, dir)) {
    if (!file.endsWith(".schema.yaml")) continue;
    const schema = readYaml(root, file);
    const id = typeof schema === "object" && schema !== null ? Reflect.get(schema, "$id") : undefined;
    if (typeof id !== "string") continue;
    if (schemas.has(id)) throw new Unreadable(file, `repeats the schema id ${id}`);
    schemas.set(id, schema);
  }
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
/** Keys that constrain a value: a property schema with none of them accepts anything. */
const CONSTRAINING = ["type", "$ref", "const", "enum", "oneOf", "anyOf", "allOf", "not", "properties", "items"];
const MAX_DEPTH = 16;

/**
 * Why a schema is not a closed shape, or undefined when it is: a closed object
 * (`additionalProperties: false`, at least one property, each property constrained and
 * each nested object closed or a declared map), a `$ref` to one, or a `oneOf`/`anyOf` of them.
 * A root map, a generic, or anything else C6 cannot read counts as open.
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
  const keys = Object.keys(schema).filter((key) => !ANNOTATIONS.has(key));
  const ref = get("$ref");
  if (typeof ref === "string" && keys.length === 1) {
    const target = schemas.get(ref);
    return target === undefined
      ? `refers to ${ref}, which no schema declares`
      : openness(target, schemas, depth + 1, root);
  }
  for (const union of ["oneOf", "anyOf"]) {
    const branches = get(union);
    if (Array.isArray(branches) && keys.every((key) => key === union || key === "type")) {
      if (branches.length === 0) return `has an empty ${union}`;
      for (const branch of branches) {
        const why = openness(branch, schemas, depth + 1, root);
        if (why !== undefined) return why;
      }
      return undefined;
    }
  }
  if (get("x-factory-map") !== undefined) return root ? "is a map, a generic envelope" : undefined;
  if (get("type") !== "object" || get("additionalProperties") !== false)
    return "is not an object with additionalProperties: false";
  if (keys.some((key) => !["type", "additionalProperties", "properties", "required"].includes(key)))
    return `uses ${keys.filter((k) => !["type", "additionalProperties", "properties", "required"].includes(k)).join(", ")}, which C6 cannot read`;
  const properties = get("properties");
  if (typeof properties !== "object" || properties === null || Object.keys(properties).length === 0)
    return "has no properties";
  for (const [name, property] of Object.entries(properties)) {
    if (typeof property !== "object" || property === null || !CONSTRAINING.some((key) => key in property))
      return `has a property ${name} that accepts any value`;
    const nested = Reflect.get(property, "type") === "object" || "properties" in property;
    if (nested) {
      const why = openness(property, schemas, depth + 1, false);
      if (why !== undefined) return `has a property ${name} that ${why}`;
    }
  }
  return undefined;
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

/** The C6 findings for the workspace. */
export function checkContracts(root: string, units: readonly Unit[]): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: Rule, file: string, detail: string): void => {
    findings.push({ check: "C6", rule, file, detail });
  };
  const charters = validCharters(root, units);
  const contracts = units.find((unit) => unit.placement.ok && unit.placement.kind === "contracts");
  let declarations: Map<string, Declaration>;
  let schemas: Map<string, unknown> = new Map();
  try {
    declarations = readDeclarations(root, contracts);
    if (contracts !== undefined && declarations.size > 0) schemas = readSchemas(root, contracts);
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    add("contracts-unreadable", error.file, `${error.message}, so C6 cannot check the contracts. Fix it`);
    return findings;
  }

  const features = units.flatMap((unit) => {
    const charter = charters.get(unit.dir);
    return unit.placement.ok && unit.placement.kind === "feature" && charter !== undefined
      ? [{ unit, charter, name: unit.placement.name, family: familyOf(unit.placement.name) }]
      : [];
  });
  const byFamily = new Map(features.map((f) => [f.family, f] as const));
  const byName = new Map(features.map((f) => [f.name, f] as const));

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

  // Declaration → charters: one implementer, the owner; every caller and receiver that exists declares its part.
  for (const declaration of declarations.values()) {
    const { id, file } = declaration;
    const claimed = [...(implementers.get(id) ?? [])].sort();
    if (claimed.length > 1)
      add(
        "two-implementers",
        file,
        `${id} is implemented by ${claimed.join(" and ")}. Keep it in ${declaration.owner} only`,
      );
    else if (claimed.length === 1 && claimed[0] !== declaration.owner)
      add(
        "wrong-implementer",
        file,
        `${id} is implemented by ${claimed[0]} but declared for ${declaration.owner}. Move the implementation, or fix the owner`,
      );
    else if (claimed.length === 0 && byName.has(declaration.owner))
      add(
        "wrong-implementer",
        file,
        `${id} is declared for ${declaration.owner}, whose charter does not ${declaration.kind === "activity" ? `implement it in ${declaration.execution === "host" ? "host_activities" : "activities"}.implements` : declaration.kind === "child" ? `define ${id.split(".").at(-2)} in workflow.types` : "receive it in workflow.receives"}. Declare it there, or fix the owner`,
      );

    for (const caller of declaration.callers) {
      const [family = "", party = ""] = caller.split(".");
      const feature = byFamily.get(family);
      if (feature === undefined) continue; // Not built yet.
      const calls = zone(feature.charter.workflow)?.calls;
      const lists: Readonly<Record<Kind, readonly string[]>> = {
        activity: calls?.activities ?? [],
        child: [...(calls?.children ?? []), ...(calls?.cancels ?? [])],
        signal: calls?.signals ?? [],
        update: [],
      };
      const declares =
        party === "dispatcher"
          ? (zone(feature.charter.api)?.dispatches ?? []).map(contractId).includes(id)
          : typesOf(feature.charter).includes(party) && lists[declaration.kind].map(contractId).includes(id);
      if (!declares)
        add(
          "undeclared-caller",
          file,
          `${id} lists the caller ${caller}, but ${feature.unit.dir}/CHARTER.md does not declare that call (${party === "dispatcher" ? "api.dispatches" : `workflow.types and the workflow.calls list for a ${declaration.kind}`}). Declare it there, or drop the caller`,
        );
    }
    for (const receiver of declaration.receivers) {
      const [family = "", type = ""] = receiver.split(".");
      const feature = byFamily.get(family);
      if (feature === undefined) continue;
      const receives = zone(feature.charter.workflow)?.receives;
      const list = declaration.kind === "update" ? receives?.updates : receives?.signals;
      if (!typesOf(feature.charter).includes(type) || !(list ?? []).map(contractId).includes(id))
        add(
          "receiver-mismatch",
          file,
          `${id} lists the receiver ${receiver}, but ${feature.unit.dir}/CHARTER.md does not receive it (workflow.types and workflow.receives). Declare it there, or drop the receiver`,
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
      );
  }
  return findings;
}
