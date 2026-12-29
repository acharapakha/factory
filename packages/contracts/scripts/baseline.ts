// The publisher and compatibility gate use the same append operation. The gate always
// seeds it from the base commit, independently of the files submitted for review.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Ajv2020 } from "ajv/dist/2020.js";
import { digest } from "../src/digest.ts";
import { DOCUMENTS, formatJson } from "./documents.ts";
import { closure, EVENTS_FILE, expandEventEnvelopes, loadEvents } from "./events.ts";
import { loadValidFixtures, type ValidFixture } from "./fixtures.ts";
import { bundle, expand, lintedSchemas } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { isJson, isObject, type Json, type JsonObject, parseId } from "./schemas.ts";
import { loadDeclarations, outputsOf, TEMPORAL_DIR } from "./temporal.ts";

export const PUB = "published";
export const BASELINE = "baseline.json";
export const COMPAT_REL = "compat/v1/openapi.compat.v1.json";
export const HTTP = ["http/v1/openapi.public.v1.json", "http/v1/openapi.instance.v1.json"];
export const DOCUMENT_PATHS = [...HTTP, COMPAT_REL];

interface BaselineDecl {
  readonly id: string;
  readonly version: string;
  readonly lifecycle: string;
  readonly identity: string;
  readonly input: string;
  readonly output: readonly string[];
  readonly semanticsDigest?: string;
}
interface BaselineEvent {
  readonly type: string;
  readonly version: string;
  readonly data: string;
  readonly envelope: string;
}
interface FamilyBaseline {
  readonly family: string;
  readonly major: number;
  readonly lifecycle: string;
  readonly schemas: Record<string, { readonly name: string; readonly digest: string; readonly schema: JsonObject }>;
  readonly declarations: Record<string, BaselineDecl>;
  readonly fixtures: Record<string, readonly ValidFixture[]>;
}
interface BaselineDoc {
  readonly version: 1;
  readonly compat: string;
  readonly http: readonly string[];
  readonly files: Readonly<Record<string, string>>;
  readonly families: Readonly<Record<string, FamilyBaseline>>;
  readonly events: Readonly<Record<string, BaselineEvent>>;
}

export type OpenApiDocument = JsonObject & { paths: JsonObject; components: JsonObject & { schemas: JsonObject } };

export function isDocument(doc: JsonObject | undefined): doc is OpenApiDocument {
  return !!doc && isObject(doc.paths) && isObject(doc.components) && isObject(doc.components.schemas);
}

export interface Snapshot {
  readonly doc: BaselineDoc;
  readonly documents: ReadonlyMap<string, OpenApiDocument>;
}

export const isBaseline = new Ajv2020({ strict: true }).compile<BaselineDoc>(
  JSON.parse(readFileSync(join(import.meta.dirname, "baseline.schema.json"), "utf8")),
);
/**
 * The one change of a published schema that is made on purpose. A model profile named its provider from a closed list,
 * so each new provider would have needed a new major version. No published client reads the list, so it became any
 * valid ID. The base takes the change in these three schemas before the comparison. Everything else, also inside them,
 * is compared as strictly as before.
 */
const CLOSED_PROVIDER = { type: "string", enum: ["claude", "codex", "agy"] };
const OPEN_PROVIDER = { type: "string", pattern: "^[a-z][a-z0-9_-]{0,63}$" };
/** Every published schema that spells the list out. The others refer to one of these. */
const PROFILE_SCHEMAS = ["EffectiveSettings", "SettingsPatch", "SettingsValues"];
const PROFILE_FIELDS = ["effort", "model", "modelClass", "provider"];

/** The value with the provider of each model profile opened, and nothing else changed. */
function openProvider(value: Json): Json {
  if (Array.isArray(value)) return value.map(openProvider);
  if (!isObject(value)) return value;
  const next = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, openProvider(child)]));
  const { properties } = value;
  if (
    isObject(properties) &&
    isDeepStrictEqual(Object.keys(properties).sort(), PROFILE_FIELDS) &&
    isDeepStrictEqual(properties.provider, CLOSED_PROVIDER)
  )
    next.properties = { ...properties, provider: OPEN_PROVIDER };
  return next;
}

/** Call this only with a base whose digests were checked. */
export function withOpenProvider(base: Snapshot): Snapshot {
  const documents = new Map<string, OpenApiDocument>();
  const files: Record<string, string> = {};
  for (const [path, document] of base.documents) {
    const schemas = Object.entries(document.components.schemas).map(([name, schema]) => [
      name,
      PROFILE_SCHEMAS.some((id) => name === `${id}_v1`) ? openProvider(schema) : schema,
    ]);
    const opened = { ...document, components: { ...document.components, schemas: Object.fromEntries(schemas) } };
    documents.set(path, opened);
    files[path] = digest(opened);
  }
  const families = structuredClone(base.doc.families) as Record<string, FamilyBaseline>;
  for (const family of Object.values(families))
    for (const [id, entry] of Object.entries(family.schemas)) {
      if (!PROFILE_SCHEMAS.some((name) => id === `urn:factory:settings:${name}:1`)) continue;
      const schema = openProvider(entry.schema);
      if (!isObject(schema)) throw new Error(`invalid schema ${id}`);
      family.schemas[id] = { ...entry, digest: digest(schema), schema };
    }
  return { documents, doc: { ...base.doc, files, families } };
}

const isDraft = (s: JsonObject): boolean => typeof s.$comment === "string" && /\blifecycle:\s*draft\b/.test(s.$comment);
const byKey = <T>(xs: readonly T[], k: (x: T) => string): T[] =>
  [...xs].sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));

export function parseObject(text: string): JsonObject | undefined {
  try {
    const v: unknown = JSON.parse(text);
    return isJson(v) && isObject(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
export function readObject(path: string) {
  return existsSync(path) ? parseObject(readFileSync(path, "utf8")) : undefined;
}

export function collectPublished(root: string) {
  const { schemas, settingsFindings } = lintedSchemas(root);
  if (schemas === undefined) {
    return settingsFindings.length > 0
      ? settingsFindings.map((f) => `${f.check} ${f.rule} ${f.file}: ${f.what}. ${f.fix}`).join("\n")
      : "profile or settings check has findings";
  }
  const declLoad = existsSync(join(root, TEMPORAL_DIR)) ? loadDeclarations(root) : { loaded: [], findings: [] };
  if (declLoad.findings.length > 0) return "temporal declarations have findings";
  const ev = existsSync(join(root, EVENTS_FILE)) ? loadEvents(root) : { events: [] };
  if (Array.isArray(ev)) return "event catalogue has findings";
  const { expanded, envelopes } =
    ev.events.length > 0
      ? expandEventEnvelopes(ev, schemas)
      : { expanded: expand(schemas), envelopes: new Map<string, string>() };
  const ids = new Set(expanded.map((s) => String(s.schema.$id)));
  const roots = new Set<string>();
  for (const s of expanded)
    if (!isTemplate(s.schema) && s.family !== "bootstrap" && !isDraft(s.schema)) roots.add(String(s.schema.$id));
  for (const { declaration: d } of declLoad.loaded)
    if (d.lifecycle !== "draft") for (const id of [d.input, ...outputsOf(d)]) if (ids.has(id)) roots.add(id);
  for (const envId of envelopes.values()) if (ids.has(envId)) roots.add(envId);
  return {
    expanded,
    published: closure(expanded, [...roots].sort()),
    decls: declLoad.loaded,
    events: ev.events,
    envelopes,
    fixtures: loadValidFixtures(root, expanded),
  };
}

type Published = Exclude<ReturnType<typeof collectPublished>, string>;

function buildCompatDocument({ published, events, envelopes }: Published): OpenApiDocument {
  const paths: Record<string, JsonObject> = {};
  const route = (path: string, operationId: string, component: string) => {
    const schema = { $ref: `#/components/schemas/${component}` };
    paths[path] = {
      post: {
        operationId,
        requestBody: { required: true, content: { "application/json": { schema } } },
        responses: { "200": { description: "OK", content: { "application/json": { schema } } } },
      },
    };
  };
  for (const s of byKey(published, (x) => String(x.schema.$id))) {
    const p = s.family === "bootstrap" || isTemplate(s.schema) ? undefined : parseId(String(s.schema.$id));
    if (p !== undefined)
      route(`/schemas/${p.family}/${p.name}/v${p.major}`, `${p.name}_v${p.major}`, `${p.name}_v${p.major}`);
  }
  for (const ev of byKey(events, (x) => x.type)) {
    const p = parseId(envelopes.get(ev.type) ?? "");
    if (p !== undefined) route(`/events/${ev.type}`, `event_${ev.type.replaceAll(".", "_")}`, `${p.name}_v${p.major}`);
  }
  return {
    openapi: "3.1.0",
    info: { title: "Factory compat", version: "1.0.0" },
    paths,
    components: { schemas: bundle(published) },
  };
}

const isDraftOperation = (operation: Json): boolean =>
  isObject(operation) && operation["x-factory-lifecycle"] === "draft";

export function publishedPaths(document: OpenApiDocument): JsonObject {
  const paths: Record<string, JsonObject> = {};
  for (const [path, methods] of Object.entries(document.paths)) {
    if (!isObject(methods)) throw new Error(`invalid path ${path}`);
    const published = Object.entries(methods).filter(([, operation]) => !isDraftOperation(operation));
    if (published.length) paths[path] = Object.fromEntries(published);
  }
  return paths;
}

// Draft routes appear in the client documents but enter the baseline only at publication.
function publishedHttp(document: OpenApiDocument): OpenApiDocument {
  const paths = publishedPaths(document);
  const schemas = document.components.schemas;
  const reached = new Set<string>();
  const visit = (value: Json): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
    } else if (isObject(value)) {
      const name =
        typeof value.$ref === "string" ? /^#\/components\/schemas\/([^/]+)/.exec(value.$ref)?.[1] : undefined;
      const schema = name && Object.hasOwn(schemas, name) ? schemas[name] : undefined;
      if (name && schema !== undefined && !reached.has(name)) {
        reached.add(name);
        visit(schema);
      }
      for (const child of Object.values(value)) visit(child);
    }
  };
  visit(paths);
  const components = Object.fromEntries(Object.entries(schemas).filter(([name]) => reached.has(name)));
  return { ...document, paths, components: { ...document.components, schemas: components } };
}

/**
 * A published schema with the fields that its marked objects have gained. From then on they are frozen too. The gate
 * compares with the base commit's publication, so it still refuses a new field that is required.
 * Everything else stays as it was published, so a removed field or a changed type can't get in here.
 */
function grown(old: JsonObject, next: Json | undefined): JsonObject {
  if (!isObject(next)) return old;
  const result: Record<string, Json> = { ...old };
  if (isObject(old.items)) result.items = grown(old.items, next.items);
  if (isObject(old.properties) && isObject(next.properties)) {
    const properties: Record<string, Json> = {};
    for (const [name, field] of Object.entries(old.properties))
      properties[name] = isObject(field) ? grown(field, next.properties[name]) : field;
    if (old["x-factory-open"] === true)
      for (const [name, field] of Object.entries(next.properties))
        if (!Object.hasOwn(properties, name)) properties[name] = field;
    result.properties = properties;
  }
  return result;
}

// Freeze published operations and component schemas, including when a new method shares an old path.
function appendDocument(current: OpenApiDocument, base?: OpenApiDocument): OpenApiDocument {
  if (!base) return current;
  const { paths, components } = base;
  const merged = { ...paths };
  for (const [path, methods] of Object.entries(current.paths)) {
    const old = paths[path];
    if (!isObject(methods) || (old !== undefined && !isObject(old))) throw new Error(`invalid path ${path}`);
    const frozen = Object.entries(old ?? {}).filter(
      ([method, operation]) => !isDraftOperation(operation) || !Object.hasOwn(methods, method),
    );
    merged[path] = { ...methods, ...Object.fromEntries(frozen) };
  }
  const schemas = { ...current.components.schemas };
  for (const [name, old] of Object.entries(components.schemas))
    schemas[name] = isObject(old) ? grown(old, schemas[name]) : old;
  return { ...base, paths: merged, components: { ...components, schemas } };
}

export function buildBaselines(
  col: Published,
  current: ReadonlyMap<string, OpenApiDocument>,
  base?: Snapshot,
): Snapshot {
  const documents = new Map<string, OpenApiDocument>();
  const files: Record<string, string> = {};
  for (const [path, doc] of current) {
    const merged = appendDocument(path === COMPAT_REL ? doc : publishedHttp(doc), base?.documents.get(path));
    documents.set(path, merged);
    files[path] = digest(merged);
  }
  const families: Record<string, FamilyBaseline> = structuredClone(base?.doc.families ?? {});
  const group = (family: string, major: number) =>
    (families[`${family}/v${major}`] ??= {
      family,
      major,
      lifecycle: "published",
      schemas: {},
      declarations: {},
      fixtures: {},
    });
  for (const s of byKey(col.published, (s) => String(s.schema.$id))) {
    const id = String(s.schema.$id);
    const p = parseId(id);
    if (!p || s.family === "bootstrap" || isTemplate(s.schema)) continue;
    const g = group(p.family, p.major);
    const old = g.schemas[id];
    if (old) {
      const schema = grown(old.schema, s.schema);
      g.schemas[id] = { ...old, digest: digest(schema), schema };
      continue;
    }
    g.schemas[id] = { name: s.name, digest: digest(s.schema), schema: s.schema };
    const fx = col.fixtures.get(id);
    if (fx) g.fixtures[id] = fx;
  }
  for (const { declaration: d } of col.decls) {
    const p = parseId(d.input);
    if (!p || d.lifecycle === "draft") continue;
    group(p.family, p.major).declarations[d.id] ??= {
      id: d.id,
      version: d.version,
      lifecycle: d.lifecycle,
      identity: d.identity,
      input: d.input,
      output: outputsOf(d),
      ...(d.semantics !== undefined ? { semanticsDigest: digest(d.semantics) } : {}),
    };
  }
  const events = { ...base?.doc.events };
  for (const { type, version, data } of col.events) {
    const envelope = col.envelopes.get(type);
    if (!envelope) throw new Error(`missing envelope for ${type}`);
    events[type] ??= { type, version, data, envelope };
  }
  return { documents, doc: { version: 1, compat: COMPAT_REL, http: HTTP, files, families, events } };
}

export function currentDocuments(root: string, col: Published) {
  const docs = new Map<string, OpenApiDocument>();
  for (const rel of HTTP) {
    const path = join(DOCUMENTS, rel.slice("http/v1/".length));
    const doc = readObject(join(root, path));
    if (!isDocument(doc)) return path;
    docs.set(rel, doc);
  }
  docs.set(COMPAT_REL, buildCompatDocument(col));
  return docs;
}

export function writeBaselines(root: string, format: typeof formatJson = formatJson): readonly string[] {
  const col = collectPublished(root);
  if (typeof col === "string") throw new Error(col);
  const current = currentDocuments(root, col);
  if (typeof current === "string") throw new Error(`missing or invalid ${current}`);
  const dir = join(root, PUB);
  const manifest = join(dir, BASELINE);
  let seed: Snapshot | undefined;
  if (existsSync(manifest)) {
    const doc = readObject(manifest);
    if (!isBaseline(doc)) throw new Error("invalid baseline manifest");
    const documents = new Map<string, OpenApiDocument>();
    for (const rel of DOCUMENT_PATHS) {
      const old = readObject(join(dir, rel));
      if (!isDocument(old) || digest(old) !== doc.files[rel]) throw new Error(`missing or modified ${rel}`);
      documents.set(rel, old);
    }
    seed = withOpenProvider({ doc, documents });
  }
  const { doc, documents } = buildBaselines(col, current, seed);
  for (const [rel, data] of documents) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), format(data, `${PUB}/${rel}`));
  }
  writeFileSync(manifest, format(doc, `${PUB}/${BASELINE}`));
  return [BASELINE, ...documents.keys()].map((rel) => `${PUB}/${rel}`).sort();
}
