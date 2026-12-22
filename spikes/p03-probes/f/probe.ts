// MCP server 2.6: register a tool from raw JSON Schema with our own validator (the probe-(a) standalone
// validator), list it from a client over InMemoryTransport, and compare the listed schema with the raw one.
import { isDeepStrictEqual } from "node:util";
import { Client } from "@modelcontextprotocol/client";
import {
  fromJsonSchema,
  InMemoryTransport,
  type JsonSchemaType,
  type JsonSchemaValidator,
  type jsonSchemaValidator,
  McpServer,
} from "@modelcontextprotocol/server";
import { validateProbeResult } from "../a/generated/validators.js";

// Raw wire-profile schema, as published (bundled, with $id, discriminator, x-factory annotation).
const inputSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:mcp:RecordEvidenceInput:1",
  type: "object",
  additionalProperties: false,
  required: ["operationKey", "note"],
  properties: {
    operationKey: {
      type: "string",
      pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$",
      "x-factory-brand": "OperationKey",
    },
    note: { type: "string", maxLength: 200 },
  },
} as const;
const outputSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:factory:effects:ProbeResult:1",
  type: "object",
  discriminator: { propertyName: "variant" },
  oneOf: [
    {
      type: "object",
      additionalProperties: false,
      required: ["variant", "authoritative", "at"],
      properties: {
        variant: { const: "absent" },
        authoritative: { type: "boolean" },
        at: { type: "string" },
      },
    },
  ],
} as const;

// Our validator provider: precompiled validators looked up by $id; never compiles at runtime.
const calls: string[] = [];
const inputCheck = (v: unknown): boolean =>
  typeof v === "object" &&
  v !== null &&
  Object.keys(v).every((k) => k === "operationKey" || k === "note") &&
  typeof (v as { operationKey?: unknown }).operationKey === "string" &&
  typeof (v as { note?: unknown }).note === "string";
const byId: Record<string, (v: unknown) => boolean> = {
  "urn:factory:mcp:RecordEvidenceInput:1": inputCheck,
  "urn:factory:effects:ProbeResult:1": (v) => validateProbeResult(v),
};
const provider: jsonSchemaValidator = {
  getValidator<T>(schema: JsonSchemaType): JsonSchemaValidator<T> {
    const id = typeof schema === "object" && schema !== null ? (schema as { $id?: string }).$id : undefined;
    const check = id === undefined ? undefined : byId[id];
    if (check === undefined) throw new Error(`no precompiled validator for ${String(id)}`);
    return (input) => {
      calls.push(id ?? "?");
      return check(input)
        ? { valid: true, data: input as T, errorMessage: undefined }
        : { valid: false, data: undefined, errorMessage: `invalid against ${id}` };
    };
  },
};

const server = new McpServer({ name: "probe", version: "0.0.0" });
server.registerTool(
  "record_evidence",
  {
    description: "probe tool",
    inputSchema: fromJsonSchema(inputSchema as unknown as JsonSchemaType, provider),
    outputSchema: fromJsonSchema(outputSchema as unknown as JsonSchemaType, provider),
  },
  async () => {
    const out = { variant: "absent", authoritative: true, at: "2026-12-22T10:00:00.000Z" };
    return { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out };
  },
);

const [clientT, serverT] = InMemoryTransport.createLinkedPair();
await server.connect(serverT);
const client = new Client({ name: "probe-client", version: "0.0.0" });
await client.connect(clientT);

const { tools } = await client.listTools();
const tool = tools.find((t) => t.name === "record_evidence");
let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
check(
  "inputSchema listed unchanged",
  isDeepStrictEqual(tool?.inputSchema, inputSchema),
  JSON.stringify(tool?.inputSchema),
);
check(
  "outputSchema listed unchanged",
  isDeepStrictEqual(tool?.outputSchema, outputSchema),
  JSON.stringify(tool?.outputSchema),
);

const good = await client.callTool({ name: "record_evidence", arguments: { operationKey: "op-1", note: "n" } });
check("valid call succeeds", good.isError !== true, JSON.stringify(good.structuredContent));
const bad = await client
  .callTool({ name: "record_evidence", arguments: { operationKey: "op-1", note: "n", extra: 1 } })
  .then(
    (r) => `isError=${r.isError} ${JSON.stringify(r.content).slice(0, 160)}`,
    (e: unknown) => `threw ${(e as Error).message.slice(0, 160)}`,
  );
check("invalid call rejected by our validator", /isError=true|threw/.test(bad) && /invalid against/.test(bad), bad);
check(
  "our validator was the one called",
  calls.includes("urn:factory:mcp:RecordEvidenceInput:1") && calls.includes("urn:factory:effects:ProbeResult:1"),
  calls.join(","),
);
await client.close();
await server.close();
process.exit(failed ? 1 : 0);
