// Test-only harness for the cross-surface shared-fixture round-trip check.
// Builds real OpenAPI 3.1, AsyncAPI 3.0.0, MCP catalogue and standalone validator artifacts
// from fixtures/shared/SharedFixture.schema.yaml and serves them over HTTP, MCP (streamable HTTP) and SSE.

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  fromJsonSchema,
  type JsonSchemaType,
  type jsonSchemaValidator,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { Ajv } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { closure, EVENTS_DOCUMENTS } from "../scripts/events.ts";
import { bundle, expand, lintedSchemas, validatorAjv, writeGenerated } from "../scripts/generate.ts";
import { HTTP_DOCUMENTS } from "../scripts/http.ts";
import { profile } from "../scripts/profile.ts";
import { isJson, isObject, type JsonObject, mapSchema, parseId } from "../scripts/schemas.ts";
import { TOOLS_DOCUMENTS } from "../scripts/tools.ts";
import { ANNOTATIONS } from "../scripts/vocabulary.ts";
import type { JsonValue } from "../src/digest.ts";
import { formats } from "../src/index.ts";

export type SchemaValidator = (value: unknown) => boolean;

export interface PublishedValidators {
  readonly standalone: SchemaValidator;
  readonly openApi: SchemaValidator;
  readonly mcpListed: SchemaValidator;
  readonly asyncApiDraft07: SchemaValidator;
}

export interface RoundTripHarness {
  readonly baseUrl: string;
  readonly mcpUrl: string;
  readonly sseUrl: string;
  readonly sseRogueUrl: string;
  readonly validatePublished: PublishedValidators;
  /** Publishes a SharedFixture fact event to the SSE stream after validating against AsyncAPI draft-07. */
  publishEvent(fixture: JsonValue): { readonly ok: boolean; readonly error?: string };
  /** Emits an unvalidated event on the rogue SSE route so the client consumer's schema check is proved. */
  emitUnvalidatedEvent(fixture: JsonValue): void;
  close(): Promise<void>;
}

const PACKAGE = resolve(import.meta.dirname, "..");
const SHARED_ID = "urn:factory:shared:SharedFixture:1";
const FAMILIES = ["common", "bootstrap", "commands", "events"] as const;

const OPERATIONS_YAML = `operations:
  - operationId: GetVersions
    method: GET
    path: /versions
    actors: [anonymous]
    scope: bootstrap
    idempotency: R
    problems: [invalid_request]
    status: 200
    outputSchemaId: urn:factory:bootstrap:VersionsResponse:1
  - operationId: GetCommand
    method: GET
    path: /v1/projects/{projectId}/commands/{commandId}
    actors: [human]
    scope: project
    idempotency: R
    problems: [unauthenticated, access_denied]
    status: 200
    outputSchemaId: urn:factory:commands:CommandReceipt:1
  - operationId: GetMachineCommand
    method: GET
    path: /v1/instance/commands/{commandId}
    actors: [admin]
    scope: instance
    idempotency: R
    problems: [unauthenticated, access_denied]
    status: 200
    outputSchemaId: urn:factory:commands:MachineCommandReceipt:1
  - operationId: SubmitSharedFixture
    method: POST
    path: /v1/projects/{projectId}/shared-fixture
    actors: [human]
    scope: project
    idempotency: C
    problems: [unauthenticated, invalid_request, access_denied]
    status: 202
    inputSchemaId: urn:factory:shared:SharedFixture:1
    outputSchemaId: urn:factory:commands:CommandReceipt:1
    resultSchemaId: urn:factory:shared:SharedFixture:1
  - operationId: GetSharedFixture
    method: GET
    path: /v1/projects/{projectId}/shared-fixture
    actors: [human]
    scope: project
    idempotency: R
    problems: [unauthenticated, access_denied]
    status: 200
    outputSchemaId: urn:factory:shared:SharedFixture:1
`;

const EVENTS_YAML = `events:
  - type: factory.shared.fixture_recorded.v1
    version: 1.0.0
    summary: Synthetic shared fixture event for cross-surface round-trip checks.
    data: urn:factory:shared:SharedFixture:1
    aggregate: shared
    producer: test-harness
    consumers: [test-client]
`;

const TOOLS_YAML = `tools:
  - name: echo_shared_fixture
    version: 1.0.0
    inputSchemaId: urn:factory:shared:SharedFixture:1
    outputSchemaId: urn:factory:shared:SharedFixture:1
    owner: shared
    requiredScope: shared.echo
    actors: [run]
    audience: run
    idempotency: [R]
    labels: [D]
    reach: [local]
    effects: []
    failures: [invalid_request]
    outageSafe: false
`;

function createAjv2020(): Ajv2020 {
  const ajv = new Ajv2020({ strict: true, allErrors: true, discriminator: true, formats });
  for (const kw of [...ANNOTATIONS, "x-extensible-enum"]) ajv.addKeyword(kw);
  return ajv;
}

function createAjvDraft07(): Ajv {
  const ajv = new Ajv({ strict: true, allErrors: true, discriminator: true, formats });
  for (const kw of [...ANNOTATIONS, "x-extensible-enum"]) ajv.addKeyword(kw);
  return ajv;
}

function isPlainRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function serverPort(srv: ReturnType<typeof createServer>): number {
  const addr = srv.address();
  assert.ok(addr !== null && typeof addr === "object", "server must be listening on a TCP port");
  return addr.port;
}

/** Builds a standalone JSON Schema 2020-12 object with reachable dependencies in `$defs` for MCP `tools/list`. */
function standaloneMcpSchema(published: ReturnType<typeof expand>, rootId: string): JsonSchemaType {
  const reachable = closure(published, [rootId]);
  const bundled = bundle(reachable);
  const parsed = parseId(rootId);
  assert.ok(parsed !== undefined, `invalid schema ID ${rootId}`);
  const rootKey = `${parsed.name}_v${parsed.major}`;
  const root = bundled[rootKey];
  assert.ok(root !== undefined, `missing bundled root ${rootKey}`);
  const rewrite = (node: JsonObject): JsonObject =>
    mapSchema(node, (n) =>
      typeof n.$ref === "string" && n.$ref.startsWith("#/components/schemas/")
        ? { ...n, $ref: `#/$defs/${n.$ref.slice("#/components/schemas/".length)}` }
        : n,
    );
  const defs: Record<string, JsonObject> = {};
  for (const [key, schema] of Object.entries(bundled)) {
    if (key !== rootKey) defs[key] = rewrite(schema);
  }
  const combined: JsonObject = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    ...rewrite(root),
    ...(Object.keys(defs).length > 0 ? { $defs: defs } : {}),
  };
  // JSON.parse returns the JSON Schema document as a fresh runtime object; fromJsonSchema validates via our Ajv provider.
  return JSON.parse(JSON.stringify(combined)) as JsonSchemaType;
}

function parseJsonObject(text: string, label: string): JsonObject {
  const parsed: unknown = JSON.parse(text);
  if (!isJson(parsed) || !isObject(parsed)) throw new Error(`${label} is not a JSON object`);
  return parsed;
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

async function toWebRequest(req: IncomingMessage, origin: string): Promise<Request> {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", origin);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) for (const item of value) headers.append(key, item);
  }
  if (method === "GET" || method === "HEAD") {
    return new Request(url, { method, headers });
  }
  const body = await readBody(req);
  return new Request(url, { method, headers, body: new Uint8Array(body) });
}

async function sendWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  if (response.body === null) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } finally {
    reader.releaseLock();
    res.end();
  }
}

function buildFactEvent(seq: number, fixture: JsonValue): Record<string, JsonValue> {
  return {
    eventId: `evt-${seq}`,
    instanceId: "inst-1",
    projectId: "proj-1",
    type: "factory.shared.fixture_recorded.v1",
    schemaId: SHARED_ID,
    schemaVersion: "1.0.0",
    aggregate: {
      kind: "shared",
      id: `shared-${seq}`,
      revision: seq,
    },
    causation: {
      variant: "command",
      commandId: `cmd-${seq}`,
      correlationId: `corr-${seq}`,
    },
    correlationId: `corr-${seq}`,
    actor: {
      instanceId: "inst-1",
      actorId: "actor-1",
      kind: "service",
    },
    producer: "test-harness",
    servingBuild: "build-1",
    observedAt: "2026-12-22T12:34:56.789Z",
    committedAt: "2026-12-22T12:34:56.789Z",
    labels: {
      sensitive: false,
      sSources: [],
      untrusted: false,
      uSources: [],
    },
    provenanceRef: "prov-1",
    data: fixture,
  };
}

export async function startRoundTripHarness(): Promise<RoundTripHarness> {
  const dir = mkdtempSync(join(tmpdir(), "contracts-round-trip-"));
  let server: ReturnType<typeof createServer> | undefined;
  const sseClients = new Set<ServerResponse>();
  const sseRogueClients = new Set<ServerResponse>();

  try {
    // 1. Assemble temp package root with SharedFixture and real catalogues.
    mkdirSync(join(dir, "schemas", "shared"), { recursive: true });
    mkdirSync(join(dir, "schemas", "tools"), { recursive: true });
    mkdirSync(join(dir, "http"), { recursive: true });
    mkdirSync(join(dir, "events"), { recursive: true });
    mkdirSync(join(dir, "mcp"), { recursive: true });
    mkdirSync(join(dir, "src"), { recursive: true });
    for (const family of FAMILIES) {
      cpSync(join(PACKAGE, "schemas", family), join(dir, "schemas", family), { recursive: true });
    }
    cpSync(
      join(PACKAGE, "schemas", "tools", "ToolCatalogueEntry.schema.yaml"),
      join(dir, "schemas", "tools", "ToolCatalogueEntry.schema.yaml"),
    );
    cpSync(
      join(PACKAGE, "fixtures", "shared", "SharedFixture.schema.yaml"),
      join(dir, "schemas", "shared", "SharedFixture.schema.yaml"),
    );
    cpSync(join(PACKAGE, "src", "formats.ts"), join(dir, "src", "formats.ts"));
    cpSync(join(PACKAGE, "src", "generics.ts"), join(dir, "src", "generics.ts"));
    writeFileSync(join(dir, "http", "operations.yaml"), OPERATIONS_YAML, "utf8");
    writeFileSync(join(dir, "events", "events.yaml"), EVENTS_YAML, "utf8");
    writeFileSync(join(dir, "mcp", "tools.yaml"), TOOLS_YAML, "utf8");

    // 2. Run real profile lint, standalone generator, and all three document builders.
    const profileFindings = profile(dir);
    assert.deepEqual(profileFindings, [], `SharedFixture must pass profile lint: ${JSON.stringify(profileFindings)}`);

    await writeGenerated(dir);
    const emittedValidator = readFileSync(join(dir, "generated", "validators", "shared.js"), "utf8");
    assert.ok(
      emittedValidator.includes("validateSharedFixture"),
      "generated shared.js must export validateSharedFixture",
    );
    assert.equal(emittedValidator.includes("require("), false, "generated shared.js must have no require() calls");

    const { schemas } = lintedSchemas(dir);
    assert.ok(schemas !== undefined, "lintedSchemas must succeed");
    const published = expand(schemas);
    const compiledStandalone = validatorAjv(published, { formats }).getSchema(SHARED_ID);
    assert.ok(compiledStandalone !== undefined, `generator Ajv must compile ${SHARED_ID}`);
    const standalone: SchemaValidator = (value) => Boolean(compiledStandalone(value));

    const httpBuilt = HTTP_DOCUMENTS.build(dir);
    assert.deepEqual(httpBuilt.findings, [], `HTTP build findings: ${JSON.stringify(httpBuilt.findings)}`);
    const openApiText = httpBuilt.documents.get("documents/openapi.public.v1.json");
    assert.ok(openApiText !== undefined, "HTTP build must produce openapi.public.v1.json");
    const openApiDoc = parseJsonObject(openApiText, "openapi.public.v1.json");

    const eventsBuilt = EVENTS_DOCUMENTS.build(dir);
    assert.deepEqual(eventsBuilt.findings, [], `Events build findings: ${JSON.stringify(eventsBuilt.findings)}`);
    const asyncApiText = eventsBuilt.documents.get("documents/asyncapi.v1.json");
    assert.ok(asyncApiText !== undefined, "Events build must produce asyncapi.v1.json");
    const asyncApiDoc = parseJsonObject(asyncApiText, "asyncapi.v1.json");

    const toolsBuilt = TOOLS_DOCUMENTS.build(dir);
    assert.deepEqual(toolsBuilt.findings, [], `Tools build findings: ${JSON.stringify(toolsBuilt.findings)}`);
    const mcpCatalogueText = toolsBuilt.documents.get("documents/mcp-catalogue.v1.json");
    assert.ok(mcpCatalogueText !== undefined, "Tools build must produce mcp-catalogue.v1.json");
    const mcpCatalogue = parseJsonObject(mcpCatalogueText, "mcp-catalogue.v1.json");
    assert.ok(
      Array.isArray(mcpCatalogue.tools) && mcpCatalogue.tools.length === 1,
      "MCP catalogue must list echo_shared_fixture",
    );

    // 3. Compile published OpenAPI 3.1 and AsyncAPI 3.0 draft-07 validators.
    const openApiAjv = createAjv2020();
    openApiAjv.addKeyword("components");
    openApiAjv.addSchema({ $id: "urn:factory:doc:openapi", components: openApiDoc.components });
    const openApiShared = openApiAjv.getSchema("urn:factory:doc:openapi#/components/schemas/SharedFixture_v1");
    const openApiCommand = openApiAjv.getSchema(
      "urn:factory:doc:openapi#/components/schemas/CommandOfSharedFixture_v1",
    );
    assert.ok(openApiShared !== undefined, "OpenAPI SharedFixture_v1 validator must compile");
    assert.ok(openApiCommand !== undefined, "OpenAPI CommandOfSharedFixture_v1 validator must compile");
    const openApi: SchemaValidator = (value) => Boolean(openApiShared(value));

    const asyncApiAjv = createAjvDraft07();
    asyncApiAjv.addKeyword("components");
    asyncApiAjv.addSchema({ $id: "urn:factory:doc:asyncapi", components: asyncApiDoc.components });
    const asyncApiShared = asyncApiAjv.getSchema(
      "urn:factory:doc:asyncapi#/components/schemas/SharedFixture_v1/schema",
    );
    const asyncApiEvent = asyncApiAjv.getSchema(
      "urn:factory:doc:asyncapi#/components/schemas/FactEventOfSharedFixture_v1/schema",
    );
    assert.ok(asyncApiShared !== undefined, "AsyncAPI draft-07 SharedFixture_v1 validator must compile");
    assert.ok(asyncApiEvent !== undefined, "AsyncAPI draft-07 FactEventOfSharedFixture_v1 validator must compile");
    const asyncApiDraft07: SchemaValidator = (value) => Boolean(asyncApiShared(value));

    // 4. Build standalone MCP JSON Schema 2020-12 object and validator provider.
    const mcpSchemaObj = standaloneMcpSchema(published, SHARED_ID);

    const mcpValidatorProvider: jsonSchemaValidator = {
      getValidator<T>(_schema: JsonSchemaType) {
        return (input: unknown) => {
          if (standalone(input)) {
            return { valid: true as const, data: input as T, errorMessage: undefined };
          }
          return {
            valid: false as const,
            data: undefined,
            errorMessage: `invalid against ${SHARED_ID}`,
          };
        };
      },
    };

    const createMcpServer = (): McpServer => {
      const mcp = new McpServer({ name: "round-trip-server", version: "1.0.0" });
      mcp.registerTool(
        "echo_shared_fixture",
        {
          description: "Echoes a validated SharedFixture back as structuredContent.",
          inputSchema: fromJsonSchema<Record<string, JsonValue>>(mcpSchemaObj, mcpValidatorProvider),
          outputSchema: fromJsonSchema<Record<string, JsonValue>>(mcpSchemaObj, mcpValidatorProvider),
        },
        async (args) => ({
          content: [{ type: "text", text: JSON.stringify(args) }],
          structuredContent: args,
        }),
      );
      return mcp;
    };

    // 5. Start test-only HTTP + MCP streamable HTTP + SSE server on loopback.
    let storedFixture: Record<string, JsonValue> | undefined;
    let eventSeq = 0;

    server = createServer(async (req, res) => {
      const method = req.method ?? "GET";
      const urlPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;

      if (urlPath === "/mcp") {
        assert.ok(server !== undefined, "server must exist");
        const webReq = await toWebRequest(req, `http://127.0.0.1:${serverPort(server)}`);
        const mcpServer = createMcpServer();
        const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        await mcpServer.connect(transport);
        const webRes = await transport.handleRequest(webReq);
        await sendWebResponse(res, webRes);
        await mcpServer.close();
        return;
      }

      if (method === "POST" && urlPath === "/v1/projects/proj-1/shared-fixture") {
        const raw = await readBody(req);
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw.toString("utf8"));
        } catch {
          res.writeHead(400, { "Content-Type": "application/problem+json" });
          res.end(
            JSON.stringify({
              type: "urn:factory:problem:invalid_request",
              title: "Invalid JSON",
              status: 400,
              code: "invalid_request",
              retryable: false,
              correlationId: "corr-http",
            }),
          );
          return;
        }
        if (!openApiCommand(parsed) || !isPlainRecord(parsed) || !isPlainRecord(parsed.payload)) {
          res.writeHead(400, { "Content-Type": "application/problem+json" });
          res.end(
            JSON.stringify({
              type: "urn:factory:problem:invalid_request",
              title: "Command failed OpenAPI schema validation",
              status: 400,
              code: "invalid_request",
              retryable: false,
              correlationId: "corr-http",
            }),
          );
          return;
        }
        storedFixture = parsed.payload;
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            commandId: typeof parsed.commandId === "string" ? parsed.commandId : "cmd-1",
            projectId: "proj-1",
            disposition: "applied",
          }),
        );
        return;
      }

      if (method === "GET" && urlPath === "/v1/projects/proj-1/shared-fixture") {
        if (storedFixture === undefined || !openApi(storedFixture)) {
          res.writeHead(404, { "Content-Type": "application/problem+json" });
          res.end(
            JSON.stringify({
              type: "urn:factory:problem:access_denied",
              title: "Not found",
              status: 404,
              code: "access_denied",
              retryable: false,
              correlationId: "corr-http",
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(storedFixture));
        return;
      }

      if (
        method === "GET" &&
        (urlPath === "/v1/projects/proj-1/events" || urlPath === "/v1/projects/proj-1/events-rogue")
      ) {
        const bucket = urlPath.endsWith("-rogue") ? sseRogueClients : sseClients;
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.flushHeaders();
        bucket.add(res);
        req.on("close", () => {
          bucket.delete(res);
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      server?.once("error", rejectListen);
      server?.listen(0, "127.0.0.1", () => resolveListen());
    });

    const port = serverPort(server);
    const baseUrl = `http://127.0.0.1:${port}`;
    const mcpUrl = `${baseUrl}/mcp`;
    const sseUrl = `${baseUrl}/v1/projects/proj-1/events`;
    const sseRogueUrl = `${baseUrl}/v1/projects/proj-1/events-rogue`;

    // 6. Fetch the actual MCP inputSchema over the wire via tools/list and compile it in a fresh Ajv 2020.
    const introspectClient = new Client({ name: "round-trip-introspect", version: "1.0.0" });
    const introspectTransport = new StreamableHTTPClientTransport(new URL(mcpUrl));
    await introspectClient.connect(introspectTransport);
    let mcpListedValidator: SchemaValidator;
    try {
      const listed = await introspectClient.listTools();
      const tool = listed.tools.find((t) => t.name === "echo_shared_fixture");
      assert.ok(tool !== undefined, "MCP tools/list must return echo_shared_fixture");
      const mcpAjv = createAjv2020();
      const compiled = mcpAjv.compile(tool.inputSchema);
      mcpListedValidator = (value) => Boolean(compiled(value));
    } finally {
      await introspectTransport.close();
      await introspectClient.close();
    }

    const writeSse = (bucket: Set<ServerResponse>, seq: number, payload: Record<string, JsonValue>): void => {
      const frame = `id: ${seq}\ndata: ${JSON.stringify(payload)}\n\n`;
      for (const client of bucket) client.write(frame);
    };

    return {
      baseUrl,
      mcpUrl,
      sseUrl,
      sseRogueUrl,
      validatePublished: {
        standalone,
        openApi,
        mcpListed: mcpListedValidator,
        asyncApiDraft07,
      },
      publishEvent(fixture: JsonValue) {
        const seq = ++eventSeq;
        const event = buildFactEvent(seq, fixture);
        if (!asyncApiEvent(event)) {
          return { ok: false, error: JSON.stringify(asyncApiEvent.errors ?? []) };
        }
        writeSse(sseClients, seq, event);
        return { ok: true };
      },
      emitUnvalidatedEvent(fixture: JsonValue) {
        const seq = ++eventSeq;
        const event = buildFactEvent(seq, fixture);
        writeSse(sseRogueClients, seq, event);
      },
      async close() {
        for (const client of [...sseClients, ...sseRogueClients]) client.end();
        sseClients.clear();
        sseRogueClients.clear();
        if (server !== undefined) {
          await new Promise<void>((resolveClose) => server?.close(() => resolveClose()));
        }
        rmSync(dir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    if (server !== undefined) {
      await new Promise<void>((resolveClose) => server?.close(() => resolveClose()));
    }
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
