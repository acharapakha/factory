// HTTP operations, bundled OpenAPI documents and the fetch client. Dev-only.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openapi } from "@readme/openapi-schemas";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parseDocument } from "yaml";
import { HTTP_STATUS, type KnownProblemCode } from "../src/problems.ts";
import { authorityFields } from "./authority.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, type DocumentSource, formatJson, formatText } from "./documents.ts";
import { closure } from "./events.ts";
import { bundle, expand, lintedSchemas } from "./generate.ts";
import { contentFreeMachine } from "./machine.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type JsonObject, parseId } from "./schemas.ts";
import { envelope, queryOf, renderSdk, targetField } from "./sdk.ts";

const FILE = "http/operations.yaml";
const PROJECT = "/v1/projects/{projectId}";
const INSTANCE = "/v1/instance";
const LOOKUP = "/commands/{commandId}";
const VERSIONS = "urn:factory:bootstrap:VersionsResponse:1";
const PROBLEM = "urn:factory:common:Problem:1";
const CORE = "urn:factory:bootstrap:BootstrapProblem:1";
const SDK = `${DOCUMENTS}/sdk.ts`;

// Mirrors operations.schema.json. The input is the payload schema, without its command envelope.
export interface Operation {
  readonly operationId: string;
  readonly method: "GET" | "POST" | "PATCH";
  readonly path: string;
  readonly actors: readonly string[];
  readonly scope: "project" | "instance" | "bootstrap" | "discovery";
  readonly idempotency: "R" | "C";
  readonly problems: readonly string[];
  readonly status: number;
  readonly inputSchemaId?: string;
  readonly outputSchemaId: string;
  readonly pending?: true;
}

const validate = new Ajv2020({ strict: true }).compile<{ operations: Operation[] }>(
  JSON.parse(readFileSync(join(import.meta.dirname, "operations.schema.json"), "utf8")),
);
// Ajv needs the schema object's dynamic anchor in scope before it sees #meta.
// Applying that definition first is redundant for the root (already an object)
// and leaves all the official document constraints and dynamic references intact.
function openApiValidator() {
  const official: unknown = openapi.v31;
  if (!isJson(official) || !isObject(official)) throw new Error("Missing OpenAPI 3.1 schema");
  return new Ajv2020({ strict: false, validateFormats: false }).compile({
    ...official,
    allOf: [{ $ref: "#/$defs/schema" }, ...(Array.isArray(official.allOf) ? official.allOf : [])],
  });
}
let meta: ReturnType<typeof openApiValidator> | undefined;

function finding(rule: string, what: string, fix: string, file = FILE): Finding {
  return { check: "http", rule, file, what, fix };
}

function load(root: string): Operation[] | Finding {
  const doc = parseDocument(readFileSync(join(root, FILE), "utf8"), { uniqueKeys: true, prettyErrors: false });
  const error = doc.errors[0];
  if (error) return finding("parse", `the YAML does not parse: ${error.message.split("\n")[0]}`, "Fix the YAML");
  const parsed: unknown = doc.toJS();
  if (!isJson(parsed) || !validate(parsed)) {
    const e = validate.errors?.[0];
    return finding(
      "malformed",
      `the catalogue does not match its schema (${e?.instancePath || "/"} ${e?.message ?? ""})`,
      "Fix the file to match scripts/operations.schema.json",
    );
  }
  return parsed.operations;
}

export function catalogueOperations(root: string, schemas: ReadonlyMap<string, { readonly digest: string }>) {
  if (!existsSync(join(root, FILE))) return [];
  const rows = load(root);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((o) => !o.pending)
    .map((o) => ({
      ...o,
      ...(o.inputSchemaId ? { inputDigest: schemas.get(o.inputSchemaId)?.digest } : {}),
      outputDigest: schemas.get(o.outputSchemaId)?.digest,
    }))
    .sort((a, b) => (a.operationId < b.operationId ? -1 : 1));
}

function receipt(scope: Operation["scope"]): string {
  return `urn:factory:commands:${scope === "instance" ? "Machine" : ""}CommandReceipt:1`;
}

function validPath(o: Operation): boolean {
  if (o.scope === "bootstrap") return o.method === "GET" && o.path === "/versions";
  if (o.scope === "discovery") return o.method === "GET" && o.path === "/v1/capabilities";
  const base = o.scope === "project" ? PROJECT : INSTANCE;
  if (!o.path.startsWith(`${base}/`)) return false;
  const path = o.path.slice(base.length);
  if (path.startsWith("/commands/")) return path === LOOKUP && o.method === "GET";
  if (path.includes("/commands/"))
    return o.scope === "project" && o.method === "POST" && /^\/work\/\{id\}\/commands\/[a-z][a-z-]*$/.test(path);
  return /^\/[a-z][a-z-]*(?:\/\{(?:id|machineId|layer)\})?(?:\/[a-z][a-z-]*)*$/.test(path);
}

function lint(rows: Operation[], schemas: readonly Authored[], report: (line: string) => void): Finding[] {
  const out: Finding[] = [];
  const ids = new Set<string>();
  const routes = new Set<string>();
  const authored = new Map(schemas.map((s) => [String(s.schema.$id), s.schema]));
  const published = new Map(expand(schemas).map((s) => [String(s.schema.$id), s.schema]));
  for (const o of rows) {
    const { operationId: id, method, path, scope, inputSchemaId: input, outputSchemaId: output } = o;
    const route = `${method} ${path.replace(/\{\w+\}/g, "{}")}`;
    const fail = (rule: string, what: string, fix: string) => out.push(finding(rule, `${id} ${what}`, fix));
    if (ids.has(id) || id === "AwaitDisposition")
      fail("duplicate-id", "repeats a client method name", "Give each operation its own ID");
    if (id === "Then") fail("reserved-id", "would make the client a thenable", "Choose another operation ID");
    ids.add(id);
    if (!validPath(o)) fail("path", `has an invalid path ${path}`, "Use a scoped path with literal command names");
    if (routes.has(route)) fail("duplicate-route", `repeats ${method} ${path}`, "List each route once");
    routes.add(route);
    if (method === "GET") {
      if (input || o.status !== 200 || o.idempotency !== "R")
        fail("read", "is not a read", "Use R, 200 and no command payload");
    } else {
      if (!input || o.idempotency !== "C")
        fail("command", "has no scoped command", "Use C and name the payload schema");
      if (o.status !== 202 || output !== receipt(scope))
        fail("receipt", "does not return its scoped receipt", `Use 202 and ${receipt(scope)}`);
    }
    for (const code of o.problems)
      if (!Object.hasOwn(HTTP_STATUS, code))
        fail("unknown-problem", `names unknown problem ${code}`, "Use a mapped problem code");
    const refs = input ? [input, output] : [output];
    if (refs.some((id) => isTemplate(authored.get(id) ?? {}))) {
      fail("template", "names a template", "Name the concrete payload or response schema");
      continue;
    }
    const query = queryOf(o);
    const result = authored.get(output);
    const props = published.get(output)?.properties;
    if (query && result && (!isObject(props) || !isObject(props[query])))
      fail("query", `has no result field for ${query}`, "Use the result schema that defines the query parameter");
    else if (method === "GET" && path.includes("{id}") && result && !targetField(path, result))
      fail("target", "has no unambiguous response target", "Require one matching item or run ID in the result");
    if (method === "GET" && path === `${PROJECT}/events` && !o.pending)
      fail("event-stream", "requires text/event-stream", "Keep the route pending until the client supports SSE");
    const missing = refs.filter((s) => !authored.has(s));
    if (o.pending) {
      if (!missing.length) fail("pending-resolved", "is pending but its schemas exist", 'Remove "pending: true"');
      else report(`http pending ${FILE}: ${id} waits for ${missing.join(" and ")}`);
    } else if (missing.length)
      fail(
        "unknown-schema",
        `names missing ${missing.join(" and ")}`,
        'Name authored schemas or mark the operation "pending: true"',
      );
    if (input && authored.has(input)) {
      const fields = authorityFields(published, input);
      if (fields.length)
        fail("input-authority", `accepts ${fields.join(", ")}`, "Use an input without authority fields");
    }
  }
  for (const [id, path, output] of [
    ["GetVersions", "/versions", VERSIONS],
    ["GetCommand", PROJECT + LOOKUP, receipt("project")],
    ["GetMachineCommand", INSTANCE + LOOKUP, receipt("instance")],
  ] as const) {
    if (!rows.some((o) => o.operationId === id && o.path === path && o.method === "GET" && o.outputSchemaId === output))
      out.push(finding("required-route", `missing ${id}`, `Declare GET ${path} returning ${output}`));
  }
  return out;
}

function known(code: string): code is KnownProblemCode {
  return Object.hasOwn(HTTP_STATUS, code);
}

function document(rows: Operation[], schemas: readonly Authored[], surface: string): JsonObject {
  const roots = new Set<string>();
  function ref(id: string) {
    const p = parseId(id);
    if (!p) throw new Error(`invalid schema ID ${id}`);
    roots.add(id);
    return { $ref: `#/components/schemas/${p.name}_v${p.major}` };
  }
  const paths: Record<string, Record<string, JsonObject>> = {};
  for (const o of rows) {
    const { operationId, method, path, scope, status, problems } = o;
    const parameters: JsonObject[] = [];
    for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
      if (!name) continue;
      const type = name === "commandId" ? "CommandId" : name === "projectId" ? "ProjectId" : "Id";
      parameters.push({ name, in: "path", required: true, schema: ref(`urn:factory:common:${type}:1`) });
    }
    const result = ref(o.outputSchemaId);
    const query = queryOf(o);
    if (query)
      parameters.push({
        name: query,
        in: "query",
        required: true,
        schema: { $ref: `${result.$ref}/properties/${query}` },
      });
    const responses: Record<string, JsonObject> = {
      [status]: {
        description: status === 202 ? "Accepted" : "OK",
        content: { "application/json": { schema: result } },
      },
    };
    for (const code of problems) {
      if (!known(code)) throw new Error(`unmapped problem ${code}`);
      const n = HTTP_STATUS[code];
      responses[n] = {
        description: problems.filter((c) => known(c) && HTTP_STATUS[c] === n).join(", "),
        content: {
          "application/problem+json": {
            schema: scope === "bootstrap" ? ref(CORE) : { anyOf: [ref(CORE), ref(PROBLEM)] },
          },
        },
      };
    }
    const entry: JsonObject = {
      operationId,
      parameters,
      responses,
      "x-factory-actors": o.actors,
      "x-factory-scope": scope,
      "x-factory-idempotency": o.idempotency,
      "x-factory-problems": problems,
      ...(scope === "bootstrap" ? { security: [] } : {}),
      ...(o.inputSchemaId
        ? { requestBody: { required: true, content: { "application/json": { schema: ref(envelopeId(o)) } } } }
        : {}),
    };
    paths[path] ??= {};
    paths[path][method.toLowerCase()] = entry;
  }
  return {
    openapi: "3.1.0",
    info: { title: `Factory ${surface}`, version: "1.0.0" },
    paths,
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas: bundle(closure(schemas, [...roots])),
    },
  };
}

function envelopeId(o: Operation) {
  return `urn:factory:commands:${envelope(o)}Of${parseId(o.inputSchemaId ?? "")?.name}:1`;
}

function build(root: string, report: (line: string) => void = () => {}) {
  const documents = new Map<string, string>();
  const rows = load(root);
  if (!Array.isArray(rows)) return { findings: [rows], documents };
  const { schemas } = lintedSchemas(root);
  if (!schemas)
    return {
      findings: [finding("blocked", "the profile or settings check has findings", "Fix those first")],
      documents,
    };
  const findings = lint(rows, schemas, report);
  if (findings.length) return { findings, documents };
  const served = rows.filter((o) => !o.pending);
  const uses: Authored[] = served.flatMap((o) =>
    o.inputSchemaId
      ? [
          {
            file: FILE,
            family: "http",
            name: `${o.operationId}Use`,
            schema: {
              $id: `urn:factory:http:${o.operationId}Use:1`,
              "x-factory-generic": { of: envelope(o), arg: o.inputSchemaId },
            },
          },
        ]
      : [],
  );
  if (uses.length) for (const f of contentFreeMachine([...schemas, ...uses])) findings.push({ ...f, check: "http" });
  const published = expand([...schemas, ...uses]);
  meta ??= openApiValidator();
  for (const surface of ["public", "instance"]) {
    const file = `${DOCUMENTS}/openapi.${surface}.v1.json`;
    const doc = document(
      served.filter((o) => (o.scope === "instance") === (surface === "instance")),
      published,
      surface,
    );
    if (!meta(doc)) {
      const e = meta.errors?.[0];
      findings.push(
        finding(
          "openapi",
          `invalid OpenAPI 3.1 at ${e?.instancePath}: ${e?.message}`,
          "Fix the document generator",
          file,
        ),
      );
    } else documents.set(file, formatJson(doc, file));
  }
  documents.set(SDK, formatText(renderSdk(served, schemas), SDK));
  return { findings, documents };
}

export const HTTP_DOCUMENTS: DocumentSource = { source: FILE, build };
export function httpCheck(root: string, report?: (line: string) => void): readonly Finding[] {
  if (!existsSync(join(root, FILE)))
    return existsSync(join(root, "schemas"))
      ? [finding("missing", "the package has no HTTP catalogue", `Restore ${FILE}`)]
      : [];
  return build(root, report).findings;
}
