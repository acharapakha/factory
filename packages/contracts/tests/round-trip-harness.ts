// Test-only harness for the cross-surface shared-fixture round-trip check.
// Builds real OpenAPI 3.1, AsyncAPI 3.0.0, MCP catalogue and standalone validator artifacts
// from fixtures/shared/SharedFixture.schema.yaml and serves them over HTTP, MCP (streamable HTTP) and SSE.

import { expect } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  fromJsonSchema,
  type JsonSchemaType,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { Ajv } from "ajv";
import { closure, EVENTS_DOCUMENTS } from "../scripts/events.ts";
import { bundle, expand, lintedSchemas, validatorAjv, writeGenerated } from "../scripts/generate.ts";
import { HTTP_DOCUMENTS } from "../scripts/http.ts";
import { loadEmittedValidator } from "../scripts/load-validator.ts";
import { isJson, isObject, type Json, type JsonObject, mapSchema, parseId } from "../scripts/schemas.ts";
import { TOOLS_DOCUMENTS } from "../scripts/tools.ts";
import { ANNOTATIONS } from "../scripts/vocabulary.ts";
import type { JsonValue } from "../src/digest.ts";
import { formats, HTTP_STATUS, type KnownProblemCode, problemType } from "../src/index.ts";

export type SchemaValidator = (value: unknown) => boolean;

export interface PublishedValidators {
  readonly standalone: SchemaValidator;
  readonly openApi: SchemaValidator;
  readonly openApiReceipt: SchemaValidator;
  readonly openApiProblem: SchemaValidator;
  readonly mcpListed: SchemaValidator;
  readonly asyncApiEvent: SchemaValidator;
  readonly asyncApiDraft07: SchemaValidator;
}

export interface RoundTripHarness {
  readonly baseUrl: string;
  readonly mcpUrl: string;
  readonly sseUrl: string;
  readonly sseRogueUrl: string;
  readonly validatePublished: PublishedValidators;
  publishEvent(fixture: JsonValue): { readonly ok: boolean; readonly error?: string };
  emitUnvalidatedEvent(fixture: JsonValue): void;
  close(): Promise<void>;
}

const PACKAGE = resolve(import.meta.dirname, "..");
const SHARED_ID = "urn:factory:shared:SharedFixture:1";
const SHARED_PATH = "/v1/projects/{projectId}/shared-fixture";
const EVENT_TYPE = "factory.shared.fixture_recorded.v1";
const FAMILIES = ["common", "bootstrap", "commands", "events"] as const;
const RECEIPT_FIXTURE: Record<string, JsonValue> = JSON.parse(
  readFileSync(join(PACKAGE, "fixtures/valid/commands/CommandReceipt/accepted-pending.json"), "utf8"),
).value;

const OPERATIONS_YAML = `operations:
  - { operationId: GetVersions, method: GET, path: /versions, actors: [anonymous], scope: bootstrap, idempotency: R, problems: [invalid_request], status: 200, outputSchemaId: "urn:factory:bootstrap:VersionsResponse:1" }
  - { operationId: GetCommand, method: GET, path: "/v1/projects/{projectId}/commands/{commandId}", actors: [human], scope: project, idempotency: R, problems: [unauthenticated, access_denied], status: 200, outputSchemaId: "urn:factory:commands:CommandReceipt:1" }
  - { operationId: GetMachineCommand, method: GET, path: "/v1/instance/commands/{commandId}", actors: [admin], scope: instance, idempotency: R, problems: [unauthenticated, access_denied], status: 200, outputSchemaId: "urn:factory:commands:MachineCommandReceipt:1" }
  - { operationId: SubmitSharedFixture, method: POST, path: "${SHARED_PATH}", actors: [human], scope: project, idempotency: C, problems: [unauthenticated, invalid_request, access_denied], status: 202, inputSchemaId: "${SHARED_ID}", outputSchemaId: "urn:factory:commands:CommandReceipt:1", resultSchemaId: "${SHARED_ID}" }
  - { operationId: GetSharedFixture, method: GET, path: "${SHARED_PATH}", actors: [human], scope: project, idempotency: R, problems: [unauthenticated, access_denied], status: 200, outputSchemaId: "${SHARED_ID}" }
`;

const EVENTS_YAML = `events:
  - { type: ${EVENT_TYPE}, version: 1.0.0, summary: Synthetic shared fixture event., data: "${SHARED_ID}", aggregate: shared, producer: test-harness, consumers: [test-client] }
`;

const TOOLS_YAML = `tools:
  - { name: echo_shared_fixture, version: 1.0.0, inputSchemaId: "${SHARED_ID}", outputSchemaId: "${SHARED_ID}", owner: shared, requiredScope: shared.echo, actors: [run], audience: run, idempotency: [R], labels: [D], reach: [local], effects: [], failures: [invalid_request], outageSafe: false }
`;

export function isPlainRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function withMcpClient<T>(url: string, name: string, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name, version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url));
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await transport.close();
    await client.close();
  }
}

function at(root: JsonObject, ...path: readonly string[]): JsonObject {
  let cur: Json | undefined = root;
  for (const key of path) {
    if (!(isObject(cur) && key in cur)) expect.unreachable(`missing ${path.join(".")} at ${key}`);
    cur = cur[key];
  }
  if (!isObject(cur)) expect.unreachable(`${path.join(".")} must be a JSON object`);
  return cur;
}

function refAt(root: JsonObject, ...path: readonly string[]): string {
  const node = at(root, ...path);
  if (!(typeof node.$ref === "string")) expect.unreachable(`missing $ref at ${path.join(".")}`);
  return node.$ref;
}

function resolvePointer(root: JsonObject, pointer: string): JsonObject {
  if (!pointer.startsWith("#/")) expect.unreachable(`expected local JSON pointer, got ${pointer}`);
  return at(
    root,
    ...pointer
      .slice(2)
      .split("/")
      .map((p) => p.replaceAll("~1", "/").replaceAll("~0", "~")),
  );
}

function standaloneMcpSchema(published: ReturnType<typeof expand>, rootId: string): JsonSchemaType {
  const bundled = bundle(closure(published, [rootId]));
  const parsed = parseId(rootId);
  if (!(parsed !== undefined)) expect.unreachable(`invalid schema ID ${rootId}`);
  const rootKey = `${parsed.name}_v${parsed.major}`;
  const root = bundled[rootKey];
  if (!(root !== undefined)) expect.unreachable(`missing bundled root ${rootKey}`);
  const rewrite = (node: JsonObject): JsonObject =>
    mapSchema(node, (n) =>
      typeof n.$ref === "string" && n.$ref.startsWith("#/components/schemas/")
        ? { ...n, $ref: `#/$defs/${n.$ref.slice("#/components/schemas/".length)}` }
        : n,
    );
  const defs = Object.fromEntries(
    Object.entries(bundled)
      .filter(([key]) => key !== rootKey)
      .map(([key, schema]) => [key, rewrite(schema)]),
  );
  const combined: JsonObject = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    ...rewrite(root),
    ...(Object.keys(defs).length > 0 ? { $defs: defs } : {}),
  };
  return JSON.parse(JSON.stringify(combined)) as JsonSchemaType;
}

function sendJson(res: ServerResponse, status: number, body: unknown, type = "application/json"): void {
  res.writeHead(status, { "Content-Type": type });
  res.end(JSON.stringify(body));
}

function sendProblem(res: ServerResponse, code: KnownProblemCode, title: string): void {
  const status = HTTP_STATUS[code];
  sendJson(
    res,
    status,
    { type: problemType(code), title, status, code, retryable: false, correlationId: "corr-http" },
    "application/problem+json",
  );
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks);
}

async function toWebRequest(req: IncomingMessage, origin: string): Promise<Request> {
  const method = req.method ?? "GET";
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) for (const item of value) headers.append(key, item);
  }
  const url = new URL(req.url ?? "/", origin);
  return method === "GET" || method === "HEAD"
    ? new Request(url, { method, headers })
    : new Request(url, { method, headers, body: new Uint8Array(await readBody(req)) });
}

async function sendWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  for (const [key, value] of response.headers) res.setHeader(key, value);
  if (response.body !== null) for await (const chunk of response.body) res.write(chunk);
  res.end();
}

function buildFactEvent(seq: number, fixture: JsonValue): Record<string, JsonValue> {
  return {
    eventId: `evt-${seq}`,
    instanceId: "inst-1",
    projectId: "proj-1",
    type: EVENT_TYPE,
    schemaId: SHARED_ID,
    schemaVersion: "1.0.0",
    aggregate: { kind: "shared", id: `shared-${seq}`, revision: seq },
    causation: { variant: "command", commandId: `cmd-${seq}`, correlationId: `corr-${seq}` },
    correlationId: `corr-${seq}`,
    actor: { instanceId: "inst-1", actorId: "actor-1", kind: "service" },
    producer: "test-harness",
    servingBuild: "build-1",
    observedAt: "2026-12-22T12:34:56.789Z",
    committedAt: "2026-12-22T12:34:56.789Z",
    labels: { sensitive: false, sSources: [], untrusted: false, uSources: [] },
    provenanceRef: "prov-1",
    data: fixture,
  };
}

export async function startRoundTripHarness(): Promise<RoundTripHarness> {
  const dir = mkdtempSync(join(tmpdir(), "contracts-round-trip-"));
  let server: ReturnType<typeof createServer> | undefined;
  const sseClients = new Set<ServerResponse>();
  const sseRogueClients = new Set<ServerResponse>();

  const cleanup = async (): Promise<void> => {
    for (const client of [...sseClients, ...sseRogueClients]) client.end();
    sseClients.clear();
    sseRogueClients.clear();
    if (server !== undefined) await new Promise<void>((done) => server?.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  };

  try {
    // 1. Assemble temp package root with SharedFixture, catalogues, and resolvable dependencies.
    for (const sub of ["schemas/shared", "schemas/tools", "http", "events", "mcp", "src"]) {
      mkdirSync(join(dir, sub), { recursive: true });
    }
    for (const family of FAMILIES)
      cpSync(join(PACKAGE, "schemas", family), join(dir, "schemas", family), { recursive: true });
    for (const [src, dst] of [
      ["schemas/tools/ToolCatalogueEntry.schema.yaml", "schemas/tools/ToolCatalogueEntry.schema.yaml"],
      ["fixtures/shared/SharedFixture.schema.yaml", "schemas/shared/SharedFixture.schema.yaml"],
      ["src/formats.ts", "src/formats.ts"],
      ["src/generics.ts", "src/generics.ts"],
    ] as const) {
      cpSync(join(PACKAGE, src), join(dir, dst));
    }
    symlinkSync(join(PACKAGE, "node_modules"), join(dir, "node_modules"), "dir");
    writeFileSync(join(dir, "package.json"), '{"type":"module"}', "utf8");
    writeFileSync(join(dir, "http/operations.yaml"), OPERATIONS_YAML, "utf8");
    writeFileSync(join(dir, "events/events.yaml"), EVENTS_YAML, "utf8");
    writeFileSync(join(dir, "mcp/tools.yaml"), TOOLS_YAML, "utf8");

    // 2. Run standalone generator (which runs profile lint) and all three document builders.
    await writeGenerated(dir);
    const { schemas } = lintedSchemas(dir);
    if (!(schemas !== undefined)) expect.unreachable("lintedSchemas must succeed");
    const published = expand(schemas);
    const standalone = await loadEmittedValidator(dir, SHARED_ID);

    const buildDoc = (builder: typeof HTTP_DOCUMENTS, file: string): JsonObject => {
      const built = builder.build(dir);
      expect(built.findings, `${file} build findings: ${JSON.stringify(built.findings)}`).toStrictEqual([]);
      const parsed: unknown = JSON.parse(built.documents.get(file) ?? "");
      if (!(isJson(parsed) && isObject(parsed))) expect.unreachable(`${file} must be a JSON object`);
      return parsed;
    };
    const openApiDoc = buildDoc(HTTP_DOCUMENTS, "documents/openapi.public.v1.json");
    const asyncApiDoc = buildDoc(EVENTS_DOCUMENTS, "documents/asyncapi.v1.json");
    const mcpCatalogue = buildDoc(TOOLS_DOCUMENTS, "documents/mcp-catalogue.v1.json");

    // 3. Compile published OpenAPI 3.1 and AsyncAPI 3.0 draft-07 validators from the published documents.
    const openApiAjv = validatorAjv([], { formats });
    openApiAjv.addKeyword("components");
    openApiAjv.addKeyword("paths");
    openApiAjv.addSchema({
      $id: "urn:factory:doc:openapi",
      paths: openApiDoc.paths,
      components: openApiDoc.components,
    });
    const openApiFor = (method: "post" | "get", ...tail: readonly string[]): SchemaValidator => {
      const path = ["paths", SHARED_PATH, method, ...tail];
      at(openApiDoc, ...path);
      const pointer = `#/${path.map((k) => k.replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`;
      const fn = openApiAjv.getSchema(`urn:factory:doc:openapi${pointer}`);
      if (!(fn !== undefined)) expect.unreachable(`OpenAPI ${pointer} validator must compile`);
      return (value) => Boolean(fn(value));
    };
    const badStatus = String(HTTP_STATUS.invalid_request);
    const openApiCommand = openApiFor("post", "requestBody", "content", "application/json", "schema");
    const openApiReceipt = openApiFor("post", "responses", "202", "content", "application/json", "schema");
    const openApiProblem = openApiFor("post", "responses", badStatus, "content", "application/problem+json", "schema");
    const openApi = openApiFor("get", "responses", "200", "content", "application/json", "schema");

    const asyncApiAjv = new Ajv({ strict: true, allErrors: true, discriminator: true, formats });
    for (const kw of [...ANNOTATIONS, "x-extensible-enum", "components"]) asyncApiAjv.addKeyword(kw);
    asyncApiAjv.addSchema({ $id: "urn:factory:doc:asyncapi", components: asyncApiDoc.components });
    const streamOp = at(asyncApiDoc, "operations", "streamProjectEvents");
    const streamChannel = resolvePointer(asyncApiDoc, refAt(streamOp, "channel"));
    if (!(typeof streamChannel.address === "string"))
      expect.unreachable("streamProjectEvents channel must have an address");
    const ssePath = streamChannel.address.replace("{projectId}", "proj-1");
    if (!(ssePath.startsWith("/") && !ssePath.includes("{")))
      expect.unreachable(`streamProjectEvents channel address must be a project path: ${streamChannel.address}`);
    if (!(Array.isArray(streamOp.messages) && streamOp.messages.length > 0))
      expect.unreachable("streamProjectEvents needs messages");
    const eventMsg = streamOp.messages
      .map((entry) => {
        if (!(isObject(entry) && typeof entry.$ref === "string"))
          expect.unreachable("operation message must be a $ref");
        const chanMsg = resolvePointer(asyncApiDoc, entry.$ref);
        return typeof chanMsg.$ref === "string" ? resolvePointer(asyncApiDoc, chanMsg.$ref) : chanMsg;
      })
      .find((msg) => msg.name === EVENT_TYPE);
    if (!(eventMsg !== undefined)) expect.unreachable(`streamProjectEvents must include ${EVENT_TYPE}`);
    const eventPayloadRef = refAt(eventMsg, "payload");
    const dataRef = refAt(resolvePointer(asyncApiDoc, eventPayloadRef), "schema", "properties", "data");
    const compileAsync = (pointer: string) => {
      const fn = asyncApiAjv.getSchema(`urn:factory:doc:asyncapi${pointer}`);
      if (!(fn !== undefined)) expect.unreachable(`AsyncAPI ${pointer} validator must compile`);
      return fn;
    };
    const asyncApiEventFn = compileAsync(`${eventPayloadRef}/schema`);
    const asyncApiSharedFn = compileAsync(dataRef.endsWith("/schema") ? dataRef : `${dataRef}/schema`);
    const asyncApiEvent: SchemaValidator = (value) => Boolean(asyncApiEventFn(value));
    const asyncApiDraft07: SchemaValidator = (value) => Boolean(asyncApiSharedFn(value));

    // 4. Verify the single MCP catalogue entry and register it directly using the loaded validator.
    if (!(Array.isArray(mcpCatalogue.tools) && mcpCatalogue.tools.length === 1))
      expect.unreachable("MCP catalogue must list one tool");
    const toolEntry = mcpCatalogue.tools[0];
    if (!isObject(toolEntry)) expect.unreachable("MCP catalogue entry must be an object");
    if (toolEntry.name !== "echo_shared_fixture") expect.unreachable();
    if (toolEntry.inputSchemaId !== SHARED_ID) expect.unreachable();
    if (toolEntry.outputSchemaId !== SHARED_ID) expect.unreachable();
    const mcpSchema = fromJsonSchema<Record<string, JsonValue>>(standaloneMcpSchema(published, SHARED_ID), {
      getValidator:
        <T>() =>
        (input: unknown) =>
          standalone(input)
            ? { valid: true as const, data: input as T, errorMessage: undefined }
            : { valid: false as const, data: undefined, errorMessage: `invalid against ${SHARED_ID}` },
    });
    const createMcpServer = (): McpServer => {
      const mcp = new McpServer({ name: "round-trip-server", version: "1.0.0" });
      mcp.registerTool(
        "echo_shared_fixture",
        { description: "Echoes a validated fixture.", inputSchema: mcpSchema, outputSchema: mcpSchema },
        async (args) => ({ content: [{ type: "text", text: JSON.stringify(args) }], structuredContent: args }),
      );
      return mcp;
    };

    // 5. Start test-only HTTP + MCP streamable HTTP + SSE server on loopback.
    let storedFixture: Record<string, JsonValue> | undefined;
    let eventSeq = 0;
    let baseUrl = "";

    server = createServer(async (req, res) => {
      const method = req.method ?? "GET";
      const urlPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;

      if (urlPath === "/mcp") {
        if (method === "GET") {
          res.writeHead(405, { Allow: "POST" }).end();
          return;
        }
        const mcpServer = createMcpServer();
        const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        try {
          await mcpServer.connect(transport);
          await sendWebResponse(res, await transport.handleRequest(await toWebRequest(req, baseUrl)));
        } finally {
          await mcpServer.close();
        }
        return;
      }

      if (method === "POST" && urlPath === "/v1/projects/proj-1/shared-fixture") {
        let parsed: unknown;
        try {
          parsed = JSON.parse((await readBody(req)).toString("utf8"));
        } catch {}
        if (!openApiCommand(parsed) || !isPlainRecord(parsed) || !isPlainRecord(parsed.payload)) {
          sendProblem(res, "invalid_request", "Command failed OpenAPI schema validation");
          return;
        }
        storedFixture = parsed.payload;
        const commandId = typeof parsed.commandId === "string" ? parsed.commandId : RECEIPT_FIXTURE.commandId;
        sendJson(res, 202, {
          ...RECEIPT_FIXTURE,
          commandId,
          projectId: "proj-1",
          operationName: "SubmitSharedFixture",
          originalSchemaId: SHARED_ID,
        });
        return;
      }

      if (method === "GET" && urlPath === "/v1/projects/proj-1/shared-fixture") {
        if (storedFixture === undefined || !openApi(storedFixture)) sendProblem(res, "access_denied", "Not found");
        else sendJson(res, 200, storedFixture);
        return;
      }

      if (
        method === "GET" &&
        (urlPath === "/v1/projects/proj-1/events" || urlPath === "/v1/projects/proj-1/events-rogue")
      ) {
        const bucket = urlPath.endsWith("-rogue") ? sseRogueClients : sseClients;
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" }).flushHeaders();
        bucket.add(res);
        req.on("close", () => bucket.delete(res));
        return;
      }

      res.writeHead(404).end();
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      server?.once("error", rejectListen);
      server?.listen(0, "127.0.0.1", () => resolveListen());
    });

    const addr = server.address();
    if (!(addr !== null && typeof addr === "object")) expect.unreachable("server must be listening on a TCP port");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    const mcpUrl = `${baseUrl}/mcp`;

    // 6. Fetch the actual MCP inputSchema over the wire via tools/list and compile it in validatorAjv.
    const mcpListed = await withMcpClient(mcpUrl, "round-trip-introspect", async (client) => {
      const tool = (await client.listTools()).tools.find((t) => t.name === "echo_shared_fixture");
      if (!(tool !== undefined)) expect.unreachable("MCP tools/list must return echo_shared_fixture");
      const compiled = validatorAjv([], { formats }).compile(tool.inputSchema);
      return (value: unknown) => Boolean(compiled(value));
    });

    const writeSse = (bucket: Set<ServerResponse>, seq: number, payload: Record<string, JsonValue>): void => {
      const frame = `id: ${seq}\ndata: ${JSON.stringify(payload)}\n\n`;
      for (const client of bucket) client.write(frame);
    };

    return {
      baseUrl,
      mcpUrl,
      sseUrl: `${baseUrl}${ssePath}`,
      sseRogueUrl: `${baseUrl}${ssePath}-rogue`,
      validatePublished: {
        standalone,
        openApi,
        openApiReceipt,
        openApiProblem,
        mcpListed,
        asyncApiEvent,
        asyncApiDraft07,
      },
      publishEvent(fixture: JsonValue) {
        const seq = ++eventSeq;
        const event = buildFactEvent(seq, fixture);
        if (!asyncApiEventFn(event)) return { ok: false, error: JSON.stringify(asyncApiEventFn.errors ?? []) };
        writeSse(sseClients, seq, event);
        return { ok: true };
      },
      emitUnvalidatedEvent(fixture: JsonValue) {
        const seq = ++eventSeq;
        writeSse(sseRogueClients, seq, buildFactEvent(seq, fixture));
      },
      close: cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
