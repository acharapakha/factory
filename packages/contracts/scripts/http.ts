// HTTP operations, bundled OpenAPI documents and the fetch client. Dev-only.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openapi } from "@readme/openapi-schemas";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parseDocument } from "yaml";
import { ENROLLMENT_UPLOAD } from "../src/http.ts";
import { HTTP_STATUS, type KnownProblemCode } from "../src/problems.ts";
import { authorityFields } from "./authority.ts";
import type { Finding } from "./checks.ts";
import { DOCUMENTS, type DocumentSource } from "./documents.ts";
import { closure } from "./events.ts";
import { bundle, expand, lintedSchemas } from "./generate.ts";
import { contentFreeMachine } from "./machine.ts";
import { isTemplate } from "./profile.ts";
import { type Authored, isJson, isObject, type Json, type JsonObject, parseId, subschemas } from "./schemas.ts";
import { envelope, jsonRequestId, pathParameterNames, queryOf, readFields, renderSdk, targetField } from "./sdk.ts";

const FILE = "http/operations.yaml";
const PROJECT = "/v1/projects/{projectId}";
const INSTANCE = "/v1/instance";
const UPLOAD = `${PROJECT}/enrollments/{enrollmentId}/secrets/{purpose}`;
const LOOKUP = "/commands/{commandId}";
const VERSIONS = "urn:factory:bootstrap:VersionsResponse:1";
const PROBLEM = "urn:factory:common:Problem:1";
const CORE = "urn:factory:bootstrap:BootstrapProblem:1";
const SDK = `${DOCUMENTS}/sdk.ts`;
const OPERATIONS = `${DOCUMENTS}/operations.ts`;
/** The only calls whose answer may get new fields later (CHARTER.md says why). A further one is a decision. */
const MAY_GROW: ReadonlySet<string> = new Set(["ListInstanceProjects", "RequestProject"]);

// Mirrors operations.schema.json. A command's input is the payload without its envelope.
export interface Operation {
  readonly operationId: string;
  readonly description?: string;
  readonly method: "GET" | "POST" | "PATCH";
  readonly path: string;
  readonly actors: readonly string[];
  readonly scope: "project" | "instance" | "bootstrap" | "discovery";
  readonly idempotency: "R" | "C";
  readonly problems: readonly string[];
  readonly status: number;
  readonly inputSchemaId?: string;
  readonly outputSchemaId: string;
  readonly resultSchemaId?: string;
  readonly requiresRevision?: true;
  readonly payloadRevision?: true;
  readonly reservedTenant?: true;
  readonly stepUp?: "optional" | "required";
  readonly binaryUpload?: true;
  readonly plainJson?: true;
  readonly draft?: true;
  readonly pending?: true;
  readonly noStore?: true;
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
  return parsed.operations.map((operation) =>
    operation.scope === "bootstrap" || operation.problems.includes("login_unavailable")
      ? operation
      : { ...operation, problems: [...operation.problems, "login_unavailable"] },
  );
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
      ...(o.resultSchemaId ? { resultDigest: schemas.get(o.resultSchemaId)?.digest } : {}),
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
  if (o.path === UPLOAD) return o.method === "POST" && o.binaryUpload === true;
  if (path === "/enrollments/{enrollmentId}/control") return o.scope === "project" && o.method === "POST";
  if (path === "/settings/challenges/{challengeId}") return o.method === "GET";
  if (path.startsWith("/commands/")) return path === LOOKUP && o.method === "GET";
  if (path.includes("/commands/"))
    return o.scope === "project" && o.method === "POST" && /^\/work\/\{id\}\/commands\/[a-z][a-z-]*$/.test(path);
  if (o.scope === "project") {
    if (path === "/inbox/{entryId}" || path === "/inbox/{entryId}/evidence/{id}") return o.method === "GET";
    if (path === "/work/{id}/drafts/{draftId}/discard") return o.method === "POST";
    if (path === "/leases/queue/{requestId}") return o.method === "GET";
    if (
      /^\/(?:leases\/\{leaseId\}\/(?:renew|release|force-release|extend-hold)|resources\/\{resourceId\}\/retire)$/.test(
        path,
      )
    )
      return o.method === "POST";
  }
  return /^\/[a-z][a-z-]*(?:\/\{(?:id|machineId|layer)\})?(?:\/[a-z][a-z-]*)*$/.test(path);
}

function hasOpenObject(node: JsonObject): boolean {
  if (node["x-factory-open"] === true && node.type === "object") return true;
  return subschemas(node, "").some(([, child]) => hasOpenObject(child));
}

function lint(rows: Operation[], schemas: readonly Authored[], report: (line: string) => void): Finding[] {
  const out: Finding[] = [];
  const ids = new Set<string>();
  const routes = new Set<string>();
  const authored = new Map(schemas.map((s) => [String(s.schema.$id), s.schema]));
  const expanded = expand(schemas);
  const published = new Map(expanded.map((s) => [String(s.schema.$id), s.schema]));
  const open = new Set(expanded.filter(({ schema }) => hasOpenObject(schema)).map((s) => String(s.schema.$id)));
  const openIn = (id: string) =>
    published.has(id) ? closure(expanded, [id]).filter((s) => open.has(String(s.schema.$id))) : [];
  const mayGrow = new Set<string>();
  for (const o of rows) {
    const { operationId: id, method, path, scope, inputSchemaId: input, outputSchemaId: output, resultSchemaId } = o;
    const route = `${method} ${path.replace(/\{\w+\}/g, "{}")}`;
    const fail = (rule: string, what: string, fix: string) => out.push(finding(rule, `${id} ${what}`, fix));
    if (ids.has(id) || id === "AwaitDisposition")
      fail("duplicate-id", "repeats a client method name", "Give each operation its own ID");
    if (id === "Then") fail("reserved-id", "would make the client a thenable", "Choose another operation ID");
    ids.add(id);
    if (!validPath(o)) fail("path", `has an invalid path ${path}`, "Use a scoped path with literal command names");
    if (routes.has(route)) fail("duplicate-route", `repeats ${method} ${path}`, "List each route once");
    routes.add(route);
    if (o.payloadRevision && (o.requiresRevision || !input || method === "GET"))
      fail("revision", "has conflicting revision placement", "Use one revision field on a command");
    if (o.reservedTenant && (scope !== "instance" || !input || method === "GET"))
      fail("tenant-input", "has no reserved-tenant command", "Use a command on the instance surface");
    if (o.stepUp && (method === "GET" || !input)) fail("step-up", "has no command payload", "Use step-up on a command");
    if (o.binaryUpload && (path !== UPLOAD || input || id !== "UploadEnrollmentSecret"))
      fail(
        "binary-upload",
        "has an invalid upload declaration",
        "Use the enrollment upload route and binary transport",
      );
    if (o.plainJson) {
      if (
        method !== "POST" ||
        (scope !== "instance" && scope !== "project") ||
        !input ||
        !jsonRequestId(authored.get(input), authored.get(output)) ||
        o.idempotency !== "C" ||
        o.status !== 202 ||
        output === receipt(scope) ||
        resultSchemaId ||
        o.requiresRevision ||
        o.payloadRevision ||
        o.reservedTenant ||
        o.stepUp ||
        o.binaryUpload
      )
        fail(
          "plain-json",
          "has an invalid plain JSON declaration",
          "Use an instance or project POST returning its result with 202 and require a UUID requestId in both schemas",
        );
    } else if (method === "GET") {
      if (o.status !== 200 || o.idempotency !== "R" || resultSchemaId || o.requiresRevision)
        fail("read", "is not a read", "Use R and 200 with a single response schema");
      if (input && (queryOf(o) || (authored.has(input) && !readFields(o, authored.get(input)))))
        fail("read-input", "has an unsupported read input", "Use a closed object of scalar path and query parameters");
    } else {
      if ((!input && !o.binaryUpload) || o.idempotency !== "C")
        fail("command", "has no scoped command", "Use C and name the payload schema");
      if (o.status !== 202 || output !== receipt(scope))
        fail("receipt", "does not return its scoped receipt", `Use 202 and ${receipt(scope)}`);
    }
    for (const code of o.problems)
      if (!Object.hasOwn(HTTP_STATUS, code))
        fail("unknown-problem", `names unknown problem ${code}`, "Use a mapped problem code");
    const refs = [output, ...(input ? [input] : []), ...(resultSchemaId ? [resultSchemaId] : [])];
    if (refs.some((id) => isTemplate(authored.get(id) ?? {}))) {
      fail("template", "names a template", "Name the concrete payload or response schema");
      continue;
    }
    const query = queryOf(o);
    const result = authored.get(output);
    const props = published.get(output)?.properties;
    if (query && result && (!isObject(props) || !isObject(props[query])))
      fail("query", `has no result field for ${query}`, "Use the result schema that defines the query parameter");
    else if (method === "GET" && /\{(?:id|entryId|requestId)\}/.test(path) && result && !targetField(path, result))
      fail("target", "has no unambiguous response target", "Require one matching ID in the result");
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
    const answers = openIn(output).map((s) => String(s.schema.$id));
    if (MAY_GROW.has(id)) for (const answer of answers) mayGrow.add(answer);
    const others = [input, resultSchemaId].flatMap((id) => (id ? openIn(id) : []));
    if (others.length || (answers.length && !MAY_GROW.has(id)))
      fail(
        "open-object",
        "carries an object marked x-factory-open",
        "Close it. Only the answers in MAY_GROW may be open",
      );
    if (input && authored.has(input)) {
      const fields = authorityFields(published, input);
      if (fields.length)
        fail("input-authority", `accepts ${fields.join(", ")}`, "Use an input without authority fields");
      const schema = authored.get(input);
      for (const name of pathParameterNames(path).filter((name) => name === "leaseId" || name === "resourceId")) {
        const field = isObject(schema?.properties) ? schema.properties[name] : undefined;
        if (
          !isObject(field) ||
          field.$ref !== "urn:factory:common:Id:1" ||
          !Array.isArray(schema?.required) ||
          !schema.required.includes(name)
        )
          fail("input-target", `has no matching payload field for ${name}`, "Require the same ID in the payload");
      }
    }
  }
  for (const id of open)
    if (!mayGrow.has(id)) out.push(finding("open-object", `${id} is open outside an answer that may grow`, "Close it"));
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
  const byId = new Map(schemas.map(({ schema }) => [String(schema.$id), schema]));
  const roots = new Set<string>();
  function ref(id: string) {
    const p = parseId(id);
    if (!p) throw new Error(`invalid schema ID ${id}`);
    roots.add(id);
    return { $ref: `#/components/schemas/${p.name}_v${p.major}` };
  }
  const securitySchemes: Record<string, JsonObject> = { bearer: { type: "http", scheme: "bearer" } };
  const paths: Record<string, Record<string, JsonObject>> = {};
  for (const o of rows) {
    const { operationId, method, path, scope, status, problems } = o;
    const parameters: JsonObject[] = [];
    const fields = o.inputSchemaId && method === "GET" ? readFields(o, byId.get(o.inputSchemaId)) : undefined;
    for (const name of pathParameterNames(path)) {
      if (fields?.some((field) => field.name === name)) continue;
      const type = name === "commandId" ? "CommandId" : name === "projectId" ? "ProjectId" : "Id";
      const schema =
        o.binaryUpload && name === "purpose"
          ? { type: "string", pattern: ENROLLMENT_UPLOAD.purposePattern }
          : ref(`urn:factory:common:${type}:1`);
      parameters.push({ name, in: "path", required: true, schema });
    }
    if (fields && o.inputSchemaId) {
      const input = ref(o.inputSchemaId);
      for (const { name, ...field } of fields)
        parameters.push({ name, ...field, schema: { $ref: `${input.$ref}/properties/${name}` } });
    }
    const result = ref(o.outputSchemaId);
    // Pages may defer a body by reference. The detail read must return the content.
    const inline = { properties: { value: { properties: { variant: { const: "inline" } } } } };
    const responseSchema = path === `${PROJECT}/inbox/{entryId}` ? { ...result, properties: { body: inline } } : result;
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
        content: { "application/json": { schema: responseSchema } },
        ...(path === `${PROJECT}/inbox/{entryId}/evidence/{id}`
          ? {
              headers: { "Content-Disposition": { required: true, schema: { const: "attachment" } } },
            }
          : {}),
        ...(o.noStore
          ? { headers: { "Cache-Control": { required: true, schema: { type: "string", const: "no-store" } } } }
          : {}),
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
    const request =
      o.inputSchemaId && method !== "GET" ? ref(o.plainJson ? o.inputSchemaId : envelopeId(o)) : undefined;
    const body =
      request && o.requiresRevision
        ? { ...request, required: ["expectedRevision"] }
        : request && o.payloadRevision
          ? { ...request, properties: { expectedRevision: false } }
          : request;
    const entry: Record<string, Json> = {
      operationId,
      ...(o.description ? { description: o.description } : {}),
      parameters,
      responses,
      "x-factory-actors": o.actors,
      "x-factory-scope": scope,
      "x-factory-idempotency": o.idempotency,
      "x-factory-problems": problems,
      ...(o.draft ? { "x-factory-lifecycle": "draft" } : {}),
      ...(o.resultSchemaId ? { "x-factory-result": ref(o.resultSchemaId) } : {}),
      ...(scope === "bootstrap" ? { security: [] } : {}),
      ...(body ? { requestBody: { required: true, content: { "application/json": { schema: body } } } } : {}),
    };
    if (o.stepUp) {
      securitySchemes.challengeId = { type: "apiKey", in: "header", name: "Factory-Challenge-Id" };
      securitySchemes.stepUp = { type: "apiKey", in: "header", name: "Factory-Step-Up" };
      entry.security = [
        ...(o.stepUp === "optional" ? [{ bearer: [] }] : []),
        { bearer: [], challengeId: [], stepUp: [] },
      ];
    }
    if (o.binaryUpload) {
      securitySchemes.uploadNonce = { type: "apiKey", in: "header", name: ENROLLMENT_UPLOAD.nonceHeader };
      entry.security = [{ bearer: [], uploadNonce: [] }];
      parameters.push(
        {
          name: ENROLLMENT_UPLOAD.commandHeader,
          in: "header",
          required: true,
          schema: ref("urn:factory:common:CommandId:1"),
        },
        {
          name: ENROLLMENT_UPLOAD.revisionHeader,
          in: "header",
          required: true,
          schema: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        },
      );
      entry.requestBody = {
        required: true,
        description: "Send once over HTTPS. The body is 1 to 1048576 bytes and is never logged.",
        content: {
          [ENROLLMENT_UPLOAD.mediaType]: {
            schema: { type: "string", format: "binary", minLength: 1, maxLength: ENROLLMENT_UPLOAD.maxBytes },
          },
        },
      };
      entry["x-factory-input-schema-id"] = ENROLLMENT_UPLOAD.schemaId;
    }
    paths[path] ??= {};
    paths[path][method.toLowerCase()] = entry;
  }
  return {
    openapi: "3.1.0",
    info: { title: `Factory ${surface}`, version: "1.0.0" },
    paths,
    security: [{ bearer: [] }],
    components: {
      securitySchemes,
      schemas: bundle(closure(schemas, [...roots])),
    },
  };
}

function envelopeId(o: Operation) {
  return `urn:factory:commands:${envelope(o)}Of${parseId(o.inputSchemaId ?? "")?.name}:1`;
}

function inputMetadata(o: Operation, byId: ReadonlyMap<string, JsonObject>) {
  const { inputSchemaId: schemaId } = o;
  if (schemaId && o.plainJson) return { kind: "json", schemaId };
  const schema = schemaId && byId.get(schemaId);
  const properties = schema && isObject(schema.properties) ? schema.properties : {};
  if (schemaId && o.method !== "GET") {
    const command = byId.get(envelopeId(o));
    if (!isObject(command?.properties) || !Array.isArray(command.required)) throw new Error("Missing command envelope");
    const required = command.required;
    const fields = Object.entries(command.properties).flatMap(([name, field]) =>
      isObject(field) && typeof field.$ref === "string"
        ? [{ name, schemaId: field.$ref, required: required.includes(name) }]
        : [],
    );
    const targets = pathParameterNames(o.path).filter((name) => name === "resourceId" || name === "leaseId");
    return { kind: "command", schemaId, fields, targets, matchCommandId: Object.hasOwn(properties, "commandId") };
  }
  if (schemaId) {
    const fields = readFields(o, schema || undefined)?.map(({ name, in: location }) => {
      const property = properties[name];
      return { name, in: location, integer: isObject(property) && property.type === "integer" };
    });
    if (!fields) throw new Error("Missing read input");
    return { kind: "fields", schemaId, fields };
  }
  const name = queryOf(o);
  if (!name) return null;
  const result = byId.get(o.outputSchemaId)?.properties;
  const field = isObject(result) ? result[name] : undefined;
  if (!isObject(field) || !Array.isArray(field.enum)) throw new Error("Missing query choices");
  return { kind: "choice", name, choices: field.enum };
}

function build(root: string, report: (line: string) => void = () => {}, input?: ReturnType<typeof lintedSchemas>) {
  const documents = new Map<string, string>();
  const rows = load(root);
  if (!Array.isArray(rows)) return { findings: [rows], documents };
  const { schemas } = input ?? lintedSchemas(root);
  if (!schemas)
    return {
      findings: [finding("blocked", "the profile or settings check has findings", "Fix those first")],
      documents,
    };
  const findings = lint(rows, schemas, report);
  if (findings.length) return { findings, documents };
  const served = rows.filter((o) => !o.pending);
  const uses: Authored[] = served.flatMap((o) =>
    o.inputSchemaId && o.method !== "GET" && !o.plainJson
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
    } else documents.set(file, JSON.stringify(doc));
  }
  documents.set(SDK, renderSdk(served, schemas));
  const byId = new Map(published.map(({ schema }) => [String(schema.$id), schema]));
  const operations = served
    .map((o) => ({
      operationId: o.operationId,
      method: o.method,
      path: o.path,
      scope: o.scope,
      status: o.status,
      noStore: o.noStore,
      input: inputMetadata(o, byId),
    }))
    .sort((a, b) => (a.operationId < b.operationId ? -1 : 1));
  documents.set(
    OPERATIONS,
    `// Generated from http/operations.yaml. Do not edit.
export const operations = ${JSON.stringify(operations)} as const;
export type HttpOperation = (typeof operations)[number];`,
  );
  return { findings, documents };
}

export const HTTP_DOCUMENTS: DocumentSource = { source: FILE, build };
export function httpCheck(
  root: string,
  report?: (line: string) => void,
  input?: ReturnType<typeof lintedSchemas>,
): readonly Finding[] {
  if (!existsSync(join(root, FILE)))
    return existsSync(join(root, "schemas"))
      ? [finding("missing", "the package has no HTTP catalogue", `Restore ${FILE}`)]
      : [];
  return build(root, report, input).findings;
}
