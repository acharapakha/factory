// Cross-surface round-trip verification of the wire profile using real clients:
// openapi-fetch (HTTP), @modelcontextprotocol/client (MCP streamable HTTP) and eventsource (SSE).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { EventSource } from "eventsource";
import createClient from "openapi-fetch";
import { digest, type JsonValue } from "../src/digest.ts";
import { type RoundTripHarness, startRoundTripHarness } from "./round-trip-harness.ts";

interface ValidCase {
  readonly name: string;
  readonly value: Record<string, JsonValue>;
}

interface InvalidCase {
  readonly name: string;
  readonly patch: Record<string, JsonValue>;
}

interface CasesFile {
  readonly valid: readonly ValidCase[];
  readonly invalid: readonly InvalidCase[];
}

const CASES_PATH = join(import.meta.dirname, "../fixtures/shared/cases.json");
const CASES: CasesFile = JSON.parse(readFileSync(CASES_PATH, "utf8"));
const BASE_VALID = CASES.valid[0]?.value;
assert.ok(BASE_VALID !== undefined, "cases.json must define at least one valid fixture");

/** Typed path map matching the generated OpenAPI 3.1 document for the shared-fixture probe routes. */
interface SharedFixturePaths {
  "/v1/projects/{projectId}/shared-fixture": {
    post: {
      parameters: {
        path: { projectId: string };
      };
      requestBody: {
        content: {
          "application/json": {
            schemaId: "urn:factory:shared:SharedFixture:1";
            commandId: string;
            payload: Record<string, JsonValue>;
          };
        };
      };
      responses: {
        202: {
          content: {
            "application/json": {
              commandId: string;
              projectId: string;
              disposition: string;
            };
          };
        };
        400: {
          content: {
            "application/problem+json": {
              code: string;
              status: number;
              title: string;
            };
          };
        };
      };
    };
    get: {
      parameters: {
        path: { projectId: string };
      };
      responses: {
        200: {
          content: {
            "application/json": Record<string, JsonValue>;
          };
        };
      };
    };
  };
}

function isPlainRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Connects an EventSource, runs `trigger`, and resolves with the first received event's parsed JSON data. */
function receiveSseJson(url: string, trigger: () => void): Promise<Record<string, JsonValue>> {
  return new Promise((resolve, reject) => {
    const es = new EventSource(url);
    const timer = setTimeout(() => {
      es.close();
      reject(new Error(`timed out waiting for SSE event from ${url}`));
    }, 5_000);
    es.addEventListener("open", () => {
      try {
        trigger();
      } catch (error) {
        clearTimeout(timer);
        es.close();
        reject(error);
      }
    });
    es.addEventListener("message", (event) => {
      clearTimeout(timer);
      es.close();
      try {
        const parsed: unknown = JSON.parse(String(event.data));
        if (!isPlainRecord(parsed)) {
          reject(new Error("SSE event payload is not a JSON object"));
          return;
        }
        resolve(parsed);
      } catch (error) {
        reject(error);
      }
    });
    es.addEventListener("error", (event) => {
      clearTimeout(timer);
      es.close();
      reject(new Error(`SSE error: ${JSON.stringify(event)}`));
    });
  });
}

let harness: RoundTripHarness;

before(async () => {
  harness = await startRoundTripHarness();
});

after(async () => {
  if (harness !== undefined) await harness.close();
});

// Why: assertion 1 — every wire-profile construct (tagged union with empty variant, optional/nullable/absent
// fields, $ref, x-factory-set, x-factory-map, branded ID, instant, Duration, ...Ms, Money, closed nested
// object, and "€😀") must survive round-tripping through HTTP, MCP (streamable HTTP) and SSE with an
// identical RFC 8785 canonical digest.
test("every valid shared fixture round-trips with identical canonical digest over HTTP, MCP and SSE", async () => {
  const httpClient = createClient<SharedFixturePaths>({ baseUrl: harness.baseUrl });
  const mcpClient = new Client({ name: "round-trip-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(harness.mcpUrl));
  await mcpClient.connect(transport);
  try {
    for (const sample of CASES.valid) {
      const expectedDigest = digest(sample.value);

      // 1. HTTP via openapi-fetch: POST command carrying fixture, then GET stored fixture.
      const posted = await httpClient.POST("/v1/projects/{projectId}/shared-fixture", {
        params: { path: { projectId: "proj-1" } },
        body: {
          schemaId: "urn:factory:shared:SharedFixture:1",
          commandId: `cmd-${sample.name}`,
          payload: sample.value,
        },
      });
      assert.equal(posted.response.status, 202, `${sample.name}: HTTP POST must return 202`);
      assert.equal(posted.error, undefined, `${sample.name}: HTTP POST must not error`);

      const fetched = await httpClient.GET("/v1/projects/{projectId}/shared-fixture", {
        params: { path: { projectId: "proj-1" } },
      });
      assert.equal(fetched.response.status, 200, `${sample.name}: HTTP GET must return 200`);
      assert.ok(fetched.data !== undefined, `${sample.name}: HTTP GET must return data`);
      assert.equal(
        digest(fetched.data),
        expectedDigest,
        `${sample.name}: HTTP round-trip digest must match sent value`,
      );

      // 2. MCP via @modelcontextprotocol/client over StreamableHTTPClientTransport.
      const toolResult = await mcpClient.callTool({
        name: "echo_shared_fixture",
        arguments: sample.value,
      });
      assert.notEqual(toolResult.isError, true, `${sample.name}: MCP callTool must succeed`);
      assert.ok(
        isPlainRecord(toolResult.structuredContent),
        `${sample.name}: MCP callTool must return structuredContent`,
      );
      assert.equal(
        digest(toolResult.structuredContent),
        expectedDigest,
        `${sample.name}: MCP round-trip digest must match sent value`,
      );

      // 3. SSE via eventsource: publish FactEvent carrying fixture and verify received data digest.
      const receivedEvent = await receiveSseJson(harness.sseUrl, () => {
        const published = harness.publishEvent(sample.value);
        assert.equal(published.ok, true, `${sample.name}: SSE publish must accept valid fixture: ${published.error}`);
      });
      assert.ok(isPlainRecord(receivedEvent.data), `${sample.name}: SSE event must carry data object`);
      assert.equal(
        harness.validatePublished.asyncApiDraft07(receivedEvent.data),
        true,
        `${sample.name}: SSE received data must pass AsyncAPI draft-07 schema`,
      );
      assert.equal(
        digest(receivedEvent.data),
        expectedDigest,
        `${sample.name}: SSE round-trip digest must match sent value`,
      );
    }
  } finally {
    await transport.close();
    await mcpClient.close();
  }
});

// Why: assertion 2 — the three published schema forms (OpenAPI 3.1 component, MCP listed inputSchema,
// and AsyncAPI 3.0 draft-07 payload) must agree identically with each other and with the generated
// standalone validator on every valid and invalid fixture.
test("OpenAPI component, MCP listed inputSchema, AsyncAPI draft-07 payload and standalone validator agree", () => {
  const { standalone, openApi, mcpListed, asyncApiDraft07 } = harness.validatePublished;

  for (const sample of CASES.valid) {
    assert.equal(standalone(sample.value), true, `${sample.name}: standalone must accept`);
    assert.equal(openApi(sample.value), true, `${sample.name}: OpenAPI component must accept`);
    assert.equal(mcpListed(sample.value), true, `${sample.name}: MCP listed inputSchema must accept`);
    assert.equal(asyncApiDraft07(sample.value), true, `${sample.name}: AsyncAPI draft-07 payload must accept`);
  }

  for (const bad of CASES.invalid) {
    const candidate: Record<string, JsonValue> = { ...BASE_VALID, ...bad.patch };
    assert.equal(standalone(candidate), false, `${bad.name}: standalone must reject`);
    assert.equal(openApi(candidate), false, `${bad.name}: OpenAPI component must reject`);
    assert.equal(mcpListed(candidate), false, `${bad.name}: MCP listed inputSchema must reject`);
    assert.equal(asyncApiDraft07(candidate), false, `${bad.name}: AsyncAPI draft-07 payload must reject`);
  }
});

// Why: assertion 3 — every surface (HTTP, MCP streamable HTTP, and SSE) must fail closed on an extra field
// over the wire, never silently stripping or accepting unknown properties.
test("every surface rejects an extra field over the wire", async () => {
  const withExtra: Record<string, JsonValue> = { ...BASE_VALID, unexpectedExtra: "nope" };

  // 1. HTTP surface via openapi-fetch.
  const httpClient = createClient<SharedFixturePaths>({ baseUrl: harness.baseUrl });
  const posted = await httpClient.POST("/v1/projects/{projectId}/shared-fixture", {
    params: { path: { projectId: "proj-1" } },
    body: {
      schemaId: "urn:factory:shared:SharedFixture:1",
      commandId: "cmd-extra-field",
      payload: withExtra,
    },
  });
  assert.equal(posted.response.status, 400, "HTTP must reject an extra field with 400");
  assert.equal(posted.data, undefined, "HTTP rejection must return no receipt data");
  assert.equal(posted.error?.code, "invalid_request", "HTTP rejection must return invalid_request problem");

  // 2. MCP surface via @modelcontextprotocol/client over StreamableHTTPClientTransport.
  const mcpClient = new Client({ name: "round-trip-client-extra", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(harness.mcpUrl));
  await mcpClient.connect(transport);
  try {
    let rejected = false;
    try {
      const result = await mcpClient.callTool({
        name: "echo_shared_fixture",
        arguments: withExtra,
      });
      if (result.isError === true) rejected = true;
    } catch {
      rejected = true;
    }
    assert.equal(rejected, true, "MCP must reject an extra field");
  } finally {
    await transport.close();
    await mcpClient.close();
  }

  // 3. SSE surface: publisher rejects extra field, and an EventSource consumer validating against
  // the AsyncAPI draft-07 payload schema rejects an unvalidated stream frame carrying an extra field.
  const publishAttempt = harness.publishEvent(withExtra);
  assert.equal(publishAttempt.ok, false, "SSE publisher must refuse an event with an extra field");

  const rogueEvent = await receiveSseJson(harness.sseRogueUrl, () => {
    harness.emitUnvalidatedEvent(withExtra);
  });
  assert.ok(isPlainRecord(rogueEvent.data), "rogue SSE frame must carry data object");
  assert.equal(
    harness.validatePublished.asyncApiDraft07(rogueEvent.data),
    false,
    "SSE consumer validating with AsyncAPI draft-07 payload schema must reject an extra field",
  );
});
