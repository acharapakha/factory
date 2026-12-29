// Cross-surface round-trip verification of the wire profile using real clients:
// openapi-fetch (HTTP), @modelcontextprotocol/client (MCP streamable HTTP) and eventsource (SSE).

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HTTP_STATUS, problemType } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { EventSource } from "eventsource";
import createClient from "openapi-fetch";
import { isPlainRecord, type RoundTripHarness, startRoundTripHarness, withMcpClient } from "./round-trip-harness.ts";

interface CasesFile {
  readonly valid: readonly { readonly name: string; readonly value: Record<string, JsonValue> }[];
  readonly invalid: readonly {
    readonly name: string;
    readonly patch?: Record<string, JsonValue>;
    readonly omit?: readonly string[];
  }[];
}

const CASES: CasesFile = JSON.parse(readFileSync(join(import.meta.dirname, "../fixtures/shared/cases.json"), "utf8"));
const BASE_VALID = CASES.valid[0]?.value;
if (!(BASE_VALID !== undefined)) expect.unreachable("cases.json must define at least one valid fixture");

/** Typed path map matching the generated OpenAPI 3.1 document for the shared-fixture probe routes. */
interface SharedFixturePaths {
  "/v1/projects/{projectId}/shared-fixture": {
    post: {
      parameters: { path: { projectId: string } };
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
        202: { content: { "application/json": Record<string, JsonValue> } };
        [HTTP_STATUS.invalid_request]: {
          content: { "application/problem+json": { type: string; code: string; status: number; title: string } };
        };
      };
    };
    get: {
      parameters: { path: { projectId: string } };
      responses: { 200: { content: { "application/json": Record<string, JsonValue> } } };
    };
  };
}

/** Connects an EventSource, runs `trigger`, and resolves with the first received event's parsed JSON data. */
function receiveSseJson(url: string, trigger: () => void): Promise<Record<string, JsonValue>> {
  return new Promise((resolve, reject) => {
    const es = new EventSource(url, { fetch: harness.fetch });
    const finish = (fn: () => void): void => {
      es.close();
      fn();
    };
    es.addEventListener("open", () => {
      try {
        trigger();
      } catch (error) {
        finish(() => reject(error));
      }
    });
    es.addEventListener("message", (event) =>
      finish(() => {
        try {
          const parsed: unknown = JSON.parse(String(event.data));
          if (!isPlainRecord(parsed)) reject(new Error("SSE event payload is not a JSON object"));
          else resolve(parsed);
        } catch (error) {
          reject(error);
        }
      }),
    );
    es.addEventListener("error", (event) => finish(() => reject(new Error(`SSE error: ${JSON.stringify(event)}`))));
  });
}

let harness: RoundTripHarness;

describe("round trip", () => {
  beforeAll(async () => {
    harness = await startRoundTripHarness();
  });

  afterAll(async () => {
    if (harness !== undefined) await harness.close();
  });

  // Why: assertion 1 — every wire-profile construct (tagged union with empty variant, optional/nullable/absent
  // fields, $ref, x-factory-set, x-factory-map, branded ID, instant, Duration, ...Ms, Money, closed nested
  // object, and "€😀") must survive round-tripping through HTTP, MCP (streamable HTTP) and SSE with an
  // identical RFC 8785 canonical digest, and every envelope/response must satisfy its published schema.
  it("every valid shared fixture round-trips with identical canonical digest over HTTP, MCP and SSE", async () => {
    const httpClient = createClient<SharedFixturePaths>({ baseUrl: harness.baseUrl, fetch: harness.fetch });
    await withMcpClient(harness.fetch, harness.mcpUrl, "round-trip-client", async (mcpClient) => {
      for (const sample of CASES.valid) {
        const expectedDigest = digest(sample.value);

        // 1. HTTP via openapi-fetch: POST command carrying fixture, validate receipt, then GET stored fixture.
        const posted = await httpClient.POST("/v1/projects/{projectId}/shared-fixture", {
          params: { path: { projectId: "proj-1" } },
          body: {
            schemaId: "urn:factory:shared:SharedFixture:1",
            commandId: `cmd-${sample.name}`,
            payload: sample.value,
          },
        });
        expect(posted.response.status, `${sample.name}: HTTP POST must return 202`).toBe(202);
        expect(posted.error, `${sample.name}: HTTP POST must not error`).toBe(undefined);
        if (!(posted.data !== undefined)) expect.unreachable(`${sample.name}: HTTP POST must return receipt`);
        expect(harness.validatePublished.openApiReceipt(posted.data), `${sample.name}: receipt schema`).toBe(true);

        const fetched = await httpClient.GET("/v1/projects/{projectId}/shared-fixture", {
          params: { path: { projectId: "proj-1" } },
        });
        expect(fetched.response.status, `${sample.name}: HTTP GET must return 200`).toBe(200);
        if (!(fetched.data !== undefined)) expect.unreachable(`${sample.name}: HTTP GET must return data`);
        expect(harness.validatePublished.openApi(fetched.data), `${sample.name}: GET response schema`).toBe(true);
        expect(digest(fetched.data), `${sample.name}: HTTP round-trip digest must match`).toBe(expectedDigest);

        // 2. MCP via @modelcontextprotocol/client over StreamableHTTPClientTransport.
        const toolResult = await mcpClient.callTool({ name: "echo_shared_fixture", arguments: sample.value });
        expect(toolResult.isError, `${sample.name}: MCP callTool must succeed`).not.toBe(true);
        if (!isPlainRecord(toolResult.structuredContent))
          expect.unreachable(`${sample.name}: MCP must return structuredContent`);
        expect(digest(toolResult.structuredContent), `${sample.name}: MCP digest must match`).toBe(expectedDigest);

        // 3. SSE via eventsource: publish FactEvent, validate full event + data, and verify data digest.
        const receivedEvent = await receiveSseJson(harness.sseUrl, () => {
          const published = harness.publishEvent(sample.value);
          expect(published.ok, `${sample.name}: SSE publish must accept valid fixture: ${published.error}`).toBe(true);
        });
        expect(harness.validatePublished.asyncApiEvent(receivedEvent), `${sample.name}: SSE event schema`).toBe(true);
        if (!isPlainRecord(receivedEvent.data)) expect.unreachable(`${sample.name}: SSE event must carry data object`);
        expect(harness.validatePublished.asyncApiDraft07(receivedEvent.data), `${sample.name}: SSE data`).toBe(true);
        expect(digest(receivedEvent.data), `${sample.name}: SSE round-trip digest must match`).toBe(expectedDigest);
      }
    });
  });

  // Why: assertion 2 — the three published schema forms (OpenAPI 3.1 component, MCP listed inputSchema,
  // and AsyncAPI 3.0 draft-07 payload) must agree identically with each other and with the emitted
  // standalone validator on every valid and invalid fixture.
  it("OpenAPI component, MCP listed inputSchema, AsyncAPI draft-07 payload and standalone validator agree", () => {
    const { standalone, openApi, mcpListed, asyncApiDraft07 } = harness.validatePublished;
    const surfaces = Object.entries({ standalone, openApi, mcpListed, asyncApiDraft07 });

    for (const sample of CASES.valid) {
      for (const [label, validate] of surfaces) expect(validate(sample.value), `${sample.name}: ${label}`).toBe(true);
    }
    for (const bad of CASES.invalid) {
      const candidate: Record<string, JsonValue> = { ...BASE_VALID, ...bad.patch };
      for (const key of bad.omit ?? []) delete candidate[key];
      for (const [label, validate] of surfaces) expect(validate(candidate), `${bad.name}: ${label}`).toBe(false);
    }
  });

  // Why: assertion 3 — every surface (HTTP, MCP streamable HTTP, and SSE) must fail closed on an extra field
  // over the wire, never silently stripping or accepting unknown properties.
  it("every surface rejects an extra field over the wire", async () => {
    const withExtra: Record<string, JsonValue> = { ...BASE_VALID, unexpectedExtra: "nope" };

    // 1. HTTP surface via openapi-fetch.
    const httpClient = createClient<SharedFixturePaths>({ baseUrl: harness.baseUrl, fetch: harness.fetch });
    const posted = await httpClient.POST("/v1/projects/{projectId}/shared-fixture", {
      params: { path: { projectId: "proj-1" } },
      body: { schemaId: "urn:factory:shared:SharedFixture:1", commandId: "cmd-extra-field", payload: withExtra },
    });
    expect(posted.response.status, "HTTP must reject an extra field").toBe(HTTP_STATUS.invalid_request);
    expect(posted.data, "HTTP rejection must return no receipt data").toBe(undefined);
    expect(harness.validatePublished.openApiProblem(posted.error), "HTTP rejection must match POST 400 schema").toBe(
      true,
    );
    expect(posted.error?.status, "problem status must equal HTTP status").toBe(posted.response.status);
    expect(posted.error?.code, "HTTP rejection must return invalid_request code").toBe("invalid_request");
    expect(posted.error?.type, "HTTP rejection must return problem type URI").toBe(problemType("invalid_request"));

    // 2. MCP surface via @modelcontextprotocol/client: assert input-validation error (not a transport/500 failure).
    await withMcpClient(harness.fetch, harness.mcpUrl, "round-trip-client-extra", async (mcpClient) => {
      const result = await mcpClient.callTool({ name: "echo_shared_fixture", arguments: withExtra });
      expect(result.isError, "MCP must return a tool error for an extra field").toBe(true);
      const errorText = Array.isArray(result.content)
        ? result.content.map((c) => (isPlainRecord(c) && typeof c.text === "string" ? c.text : "")).join("\n")
        : "";
      expect(errorText).toMatch(/Input validation error: Invalid arguments for tool echo_shared_fixture/);
    });

    // 3. SSE surface: normal subscriber stays open across invalid publish + valid marker, then consumer rejects rogue frame.
    const marker = CASES.valid[1]?.value ?? BASE_VALID;
    const firstEvent = await receiveSseJson(harness.sseUrl, () => {
      expect(harness.publishEvent(withExtra).ok, "SSE publisher must refuse an extra field").toBe(false);
      expect(harness.publishEvent(marker).ok, "SSE publisher must accept the valid marker").toBe(true);
    });
    expect(harness.validatePublished.asyncApiEvent(firstEvent), "SSE marker must pass event schema").toBe(true);
    if (!isPlainRecord(firstEvent.data)) expect.unreachable("SSE marker frame must carry data object");
    expect(digest(firstEvent.data), "invalid frame must not reach SSE subscriber before marker").toBe(digest(marker));

    const rogueEvent = await receiveSseJson(harness.sseRogueUrl, () => harness.emitUnvalidatedEvent(withExtra));
    if (!isPlainRecord(rogueEvent.data)) expect.unreachable("rogue SSE frame must carry data object");
    expect(
      harness.validatePublished.asyncApiDraft07(rogueEvent.data),
      "SSE consumer validating with AsyncAPI draft-07 payload schema must reject an extra field",
    ).toBe(false);
  });
});
