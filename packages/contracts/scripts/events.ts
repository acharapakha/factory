// The event catalogue and the AsyncAPI document: loads events/events.yaml, checks it against the schemas,
// and builds documents/asyncapi.v1.json, an AsyncAPI 3.0.0 document whose payloads are the draft-07
// multi-format form of the published schemas. Dev-only.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Ajv, type ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parseDocument } from "yaml";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, type DocumentSource } from "./documents.ts";
import { bundle, expand, lintedSchemas } from "./generate.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, mapSchema, parseId } from "./schemas.ts";

export const EVENTS_FILE = "events/events.yaml";
export const ASYNCAPI_FILE = `${DOCUMENTS}/asyncapi.v1.json`;

const CHECK = "events";
const WAKE = "urn:factory:events:WakeMessage:1";
const DRAFT_07 = "application/schema+json;version=draft-07";
/** The one major this document publishes (its file name, the stream path and info.version). */
const MAJOR = 1;

// EventEntry mirrors scripts/events.schema.json: change them together.
export interface EventEntry {
  readonly type: string;
  readonly version: string;
  readonly summary: string;
  readonly data: string;
  readonly aggregate: string;
  readonly producer: string;
  readonly consumers: readonly string[];
}
export interface EventCatalogue {
  readonly events: readonly EventEntry[];
}
type Catalogue = EventCatalogue;

function finding(rule: string, what: string, fix: string, file: string = EVENTS_FILE): Finding {
  return { check: CHECK, rule, file, what, fix };
}

let compiledMeta: ValidateFunction<Catalogue> | undefined;
function meta(): ValidateFunction<Catalogue> {
  compiledMeta ??= new Ajv2020({ allErrors: true, strict: true }).compile<Catalogue>(
    JSON.parse(readFileSync(join(import.meta.dirname, "events.schema.json"), "utf8")),
  );
  return compiledMeta;
}

let compiledAsyncApi: ValidateFunction | undefined;
/**
 * The official AsyncAPI 3.0.0 schema. It embeds its own draft-07 meta-schema and names formats it does not
 * define, so it compiles only in a non-strict Ajv without a meta-schema of its own.
 */
function asyncApi(): ValidateFunction {
  compiledAsyncApi ??= new Ajv({
    allErrors: true,
    strict: false,
    validateFormats: false,
    meta: false,
    validateSchema: false,
  }).compile(
    JSON.parse(readFileSync(createRequire(import.meta.url).resolve("@asyncapi/specs/schemas/3.0.0.json"), "utf8")),
  );
  return compiledAsyncApi;
}

/** The parsed catalogue, or the findings that stop it from loading. */
export function loadEvents(root: string): Catalogue | Finding[] {
  const doc = parseDocument(readFileSync(join(root, EVENTS_FILE), "utf8"), { uniqueKeys: true, prettyErrors: false });
  const error = doc.errors[0];
  if (error !== undefined) {
    return [finding("parse", `the YAML does not parse: ${error.message.split("\n")[0] ?? ""}`, "Fix the YAML")];
  }
  const parsed: unknown = doc.toJS();
  const validate = meta();
  if (!isJson(parsed) || !validate(parsed)) {
    const e = validate.errors?.[0];
    return [
      finding(
        "malformed",
        `the catalogue does not match its schema${e === undefined ? "" : ` (${e.instancePath || "/"} ${e.message ?? ""})`}`,
        "Fix the file to match scripts/events.schema.json",
      ),
    ];
  }
  return parsed;
}

/** The major a `factory.<family>.<event>.v<major>` type names. */
function typeMajor(type: string): number {
  return Number(type.slice(type.lastIndexOf(".v") + 2));
}

/** Findings for entries that name a missing schema, a type twice, or more than one major. */
function lintEvents(catalogue: Catalogue, schemas: readonly Authored[]): Finding[] {
  const authored = new Set(schemas.filter((s) => !isTemplate(s.schema)).map((s) => String(s.schema.$id)));
  const seen = new Set<string>();
  return catalogue.events.flatMap((e): Finding[] => {
    const out: Finding[] = [];
    if (seen.has(e.type)) {
      out.push(finding("duplicate-type", `${e.type} is listed twice`, "List each event type once"));
    }
    seen.add(e.type);
    const data = parseId(e.data);
    if (!authored.has(e.data) || data === undefined) {
      out.push(
        finding("unknown-schema", `${e.type} carries ${e.data}, which is not an authored schema`, "Name a schema"),
      );
      return out;
    }
    const majors = new Set([typeMajor(e.type), data.major, Number(e.version.split(".")[0])]);
    if (majors.size > 1) {
      out.push(
        finding(
          "major-mismatch",
          `${e.type} has version ${e.version} and data ${e.data}, which name more than one major`,
          "Make the type's v<major>, the version's major and the data schema's major equal",
        ),
      );
    } else if (!majors.has(MAJOR)) {
      out.push(
        finding(
          "major-unsupported",
          `${e.type} is major ${[...majors].join()}, but the document publishes major ${MAJOR} only`,
          "Keep the event at major 1 until the document is built per major",
        ),
      );
    }
    return out;
  });
}

/** `#/components/schemas/<C>` → `#/components/schemas/<C>/schema`: components are multi-format wrappers. */
function intoWrappers(schema: JsonObject): JsonObject {
  return mapSchema(schema, (node) => (typeof node.$ref === "string" ? { ...node, $ref: `${node.$ref}/schema` } : node));
}

/** The published schemas reachable from `ids` through `$ref`. */
export function closure(published: readonly Authored[], ids: readonly string[]): Authored[] {
  const byId = new Map(published.map((s) => [String(s.schema.$id), s]));
  const reached = new Set<string>();
  const visit = (id: string): void => {
    const s = byId.get(id);
    if (s === undefined) throw new Error(`${id} is not a published schema`);
    if (reached.has(id)) return;
    reached.add(id);
    mapSchema(s.schema, (node) => {
      if (typeof node.$ref === "string") visit(node.$ref);
      return node;
    });
  };
  for (const id of ids) visit(id);
  return published.filter((s) => reached.has(String(s.schema.$id)));
}

const ref = (pointer: string): JsonObject => ({ $ref: pointer });

/** Expands `schemas` together with the instantiated `FactEvent` envelope of every event in `catalogue`. */
export function expandEventEnvelopes(
  catalogue: Catalogue,
  schemas: readonly Authored[],
): { readonly expanded: readonly Authored[]; readonly envelopes: ReadonlyMap<string, string> } {
  const uses: Authored[] = catalogue.events.map((e, i) => ({
    file: EVENTS_FILE,
    family: "events",
    name: `EventUse${i}`,
    schema: { $id: `urn:factory:events:EventUse${i}:1`, "x-factory-generic": { of: "FactEvent", arg: e.data } },
  }));
  const published = expand([...schemas, ...uses]);
  const payloadOf = new Map(
    published.filter((s) => s.file === EVENTS_FILE).map((s) => [s.name, String(s.schema.$ref)] as const),
  );
  const envelopes = new Map(catalogue.events.map((e, i) => [e.type, payloadOf.get(`EventUse${i}`) ?? ""] as const));
  return { expanded: published.filter((s) => s.file !== EVENTS_FILE), envelopes };
}

/** The AsyncAPI 3.0.0 document for the catalogue. */
function asyncApiDocument(catalogue: Catalogue, schemas: readonly Authored[]): JsonObject {
  const { expanded: published, envelopes } = expandEventEnvelopes(catalogue, schemas);
  const payloads = catalogue.events.map((e) => envelopes.get(e.type) ?? "");
  const components = bundle(closure(published, [...payloads, WAKE]));
  const component = (id: string): string => {
    const p = parseId(id);
    if (p === undefined) throw new Error(`${id} is not a schema URN`);
    return `#/components/schemas/${p.name}_v${p.major}`;
  };
  const messages: Record<string, JsonObject> = {};
  const channels: Record<string, JsonObject> = {};
  const operations: Record<string, JsonObject> = {};
  const projectId = { projectId: { description: "The project the facts belong to." } };
  catalogue.events.forEach((e, i) => {
    messages[e.type] = {
      name: e.type,
      summary: e.summary,
      contentType: "application/json",
      payload: ref(component(payloads[i] ?? "")),
      "x-factory-version": e.version,
      "x-factory-aggregate": e.aggregate,
      "x-factory-producer": e.producer,
      "x-factory-consumers": [...e.consumers],
    };
    const [, family = "", event = "", major = ""] = e.type.split(".");
    const channel = `fact.${family}.${event}.${major}`;
    channels[channel] = {
      address: `project.{projectId}.${family}.${event}.${major}`,
      description: `Internal fact subject of ${e.type}, read with the project's own credentials.`,
      parameters: projectId,
      messages: { [e.type]: ref(`#/components/messages/${e.type}`) },
    };
    operations[`publish.${e.type}`] = {
      action: "send",
      summary: `${e.producer} publishes each committed ${e.type} fact through the outbox.`,
      channel: ref(`#/channels/${channel}`),
      messages: [ref(`#/channels/${channel}/messages/${e.type}`)],
    };
  });
  channels.projectEvents = {
    address: `/v${MAJOR}/projects/{projectId}/events`,
    description:
      "The public server-sent event stream of a project's committed facts, after authorization. Each event's " +
      "id: field is its StreamCursor; a client resumes with Last-Event-ID, and an expired cursor is answered " +
      "with cursor_expired and a fresh StreamSnapshot.",
    parameters: projectId,
    messages: Object.fromEntries(catalogue.events.map((e) => [e.type, ref(`#/components/messages/${e.type}`)])),
  };
  operations.streamProjectEvents = {
    action: "send",
    summary: "The API streams each permitted fact to a subscribed client.",
    channel: ref("#/channels/projectEvents"),
    messages: catalogue.events.map((e) => ref(`#/channels/projectEvents/messages/${e.type}`)),
  };
  channels.wake = {
    address: "wake.{aggregate}.{event}",
    description: "Internal wake-ups: identifiers only; the recipient reads authoritative state.",
    parameters: {
      aggregate: { description: "The aggregate kind." },
      event: { description: "The event or work that is ready." },
    },
    messages: { WakeMessage: ref("#/components/messages/WakeMessage") },
  };
  operations.wake = {
    action: "send",
    summary: "The outbox relay publishes a wake-up for each committed wake row.",
    channel: ref("#/channels/wake"),
    messages: [ref("#/channels/wake/messages/WakeMessage")],
  };
  messages.WakeMessage = {
    name: "WakeMessage",
    summary: "A wake-up that names a fact or available work and carries no fact.",
    contentType: "application/json",
    payload: ref(component(WAKE)),
  };
  return {
    asyncapi: "3.0.0",
    info: {
      title: "Factory events",
      version: `${MAJOR}.0.0`,
      description: `Every project fact event the factory publishes, major ${MAJOR}.`,
    },
    defaultContentType: "application/json",
    channels,
    operations,
    components: {
      schemas: Object.fromEntries(
        Object.entries(components).map(([name, schema]) => [
          name,
          { schemaFormat: DRAFT_07, schema: intoWrappers(schema) },
        ]),
      ),
      messages,
    },
  };
}

/** The catalogue's findings and, when it has none, the AsyncAPI document keyed by its path. */
export function buildEvents(
  root: string,
  input?: ReturnType<typeof lintedSchemas>,
): {
  readonly findings: readonly Finding[];
  readonly documents: ReadonlyMap<string, string>;
} {
  const none = { findings: [], documents: new Map<string, string>() };
  const catalogue = loadEvents(root);
  if (Array.isArray(catalogue)) return { ...none, findings: catalogue };
  const { schemas } = input ?? lintedSchemas(root);
  if (schemas === undefined) {
    return {
      ...none,
      findings: [
        finding(
          "blocked",
          "the events check cannot run while the profile or settings check has findings",
          "Fix those first",
          "schemas",
        ),
      ],
    };
  }
  const findings = lintEvents(catalogue, schemas);
  if (findings.length > 0) return { ...none, findings };
  const document = asyncApiDocument(catalogue, schemas);
  const validate = asyncApi();
  if (!validate(document)) {
    const e = validate.errors?.[0];
    return {
      ...none,
      findings: [
        finding(
          "asyncapi-invalid",
          `the document is not valid AsyncAPI 3.0.0 (${e?.instancePath || "/"} ${e?.message ?? ""})`,
          "Fix the document builder in scripts/events.ts",
          ASYNCAPI_FILE,
        ),
      ],
    };
  }
  const broken = unresolved(document);
  if (broken.length > 0) {
    return {
      ...none,
      findings: [
        finding(
          "asyncapi-unresolved",
          `the document has ${broken.join("; ")}`,
          "Fix the document builder in scripts/events.ts",
          ASYNCAPI_FILE,
        ),
      ],
    };
  }
  return { findings: [], documents: new Map([[ASYNCAPI_FILE, JSON.stringify(document)]]) };
}

/**
 * What the AsyncAPI schema does not check: every local `$ref` points at a node of the document, and every
 * `{name}` in a channel address has a parameter.
 */
function unresolved(document: JsonObject): string[] {
  const out: string[] = [];
  const at = (pointer: string): Json | undefined =>
    pointer
      .slice(2)
      .split("/")
      .map((k) => k.replaceAll("~1", "/").replaceAll("~0", "~"))
      .reduce<Json | undefined>((node, key) => (isObject(node) ? node[key] : undefined), document);
  const visit = (node: Json): void => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (!isObject(node)) return;
    if (typeof node.$ref === "string" && (!node.$ref.startsWith("#/") || at(node.$ref) === undefined)) {
      out.push(`a $ref to ${node.$ref}, which is not in the document`);
    }
    for (const child of Object.values(node)) visit(child);
  };
  visit(document);
  const channels = isObject(document.channels) ? document.channels : {};
  for (const [name, channel] of Object.entries(channels)) {
    if (!isObject(channel) || typeof channel.address !== "string") continue;
    const parameters = isObject(channel.parameters) ? channel.parameters : {};
    for (const [, parameter] of channel.address.matchAll(/\{([^}]+)\}/g)) {
      if (parameter !== undefined && !Object.hasOwn(parameters, parameter)) {
        out.push(`channel ${name} without a parameter for {${parameter}}`);
      }
    }
  }
  return out;
}

/** The catalogue the AsyncAPI document is built from. */
export const EVENTS_DOCUMENTS: DocumentSource = { source: EVENTS_FILE, build: buildEvents };

/**
 * The `events` check: the catalogue rules. A package with schemas must have its event catalogue, so deleting
 * it (with or without the document) fails; the document's freshness is the `freshness` check's.
 */
export function eventsCheck(root: string, input?: ReturnType<typeof lintedSchemas>): readonly Finding[] {
  if (!existsSync(join(root, EVENTS_FILE))) {
    if (!existsSync(join(root, "schemas"))) return [];
    return [
      finding(
        "missing",
        "the package has schemas but no event catalogue",
        `Restore ${EVENTS_FILE}; the AsyncAPI document is built from it`,
      ),
    ];
  }
  return buildEvents(root, input).findings;
}
