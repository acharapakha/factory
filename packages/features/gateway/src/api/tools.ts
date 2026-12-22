import { randomUUID } from "node:crypto";
import {
  type DeliveryPage,
  type Digest,
  type EvidenceAcceptance,
  type EvidenceReadInput,
  type EvidenceView,
  type Fence,
  type GetWorkContextInput,
  HTTP_STATUS,
  type PipelineReadInput,
  type ProblemCode,
  problemType,
  type RecordEvidenceInput,
  type SessionAssembly,
  type ToolCatalogueEntry,
  validateEvidenceReadInput,
  validateGetWorkContextInput,
  validatePipelineReadInput,
  validateRecordEvidenceInput,
  validateToolInput,
  validateToolOutput,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { filterAuthorizedTools } from "@acharapakha/factory-domain/policy";
import { type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { type CallToolResult, Server } from "@modelcontextprotocol/server";
import { definitions } from "./definitions.ts";

export interface Admission {
  readonly assembly: Pick<
    SessionAssembly,
    "projectId" | "itemId" | "runId" | "attemptId" | "resolvedComponents" | "toolSchemaRefs"
  >;
  readonly fence: Fence;
  readonly hardDeny: readonly string[];
}

type Refusal =
  | "invalid_request"
  | "access_denied"
  | "attempt_superseded"
  | "POLICY_STORE_UNAVAILABLE"
  | "stale_revision"
  | "cursor_expired"
  | "quarantined";
type Handler<I, O> = (run: Admission, input: I) => Promise<Result<O, Refusal>>;

export interface GatewayOptions {
  /** Check the token's binding against the live fence and return the current policy on every request. */
  admit(
    tokenHash: Digest,
  ): Promise<Result<Admission, "invalid_token" | "attempt_superseded" | "access_denied" | "POLICY_STORE_UNAVAILABLE">>;
  readonly catalogue: readonly ToolCatalogueEntry[];
  readonly scanner: Scanner;
  readonly handlers: {
    readonly get_work_context?: Handler<GetWorkContextInput, WorkContext>;
    readonly record_evidence?: Handler<RecordEvidenceInput, EvidenceAcceptance>;
    readonly evidence_read?: Handler<EvidenceReadInput, EvidenceView>;
    readonly pipeline_read?: Handler<PipelineReadInput, DeliveryPage>;
  };
  discovered?(fence: Fence): void;
}

// Authentication and discovery errors use the open bootstrap vocabulary.
const statuses = { ...HTTP_STATUS, invalid_token: 401, unknown_tool: 404 };

export function problem(code: ProblemCode | "invalid_token" | "unknown_tool") {
  if (!Object.hasOwn(statuses, code)) code = "access_denied";
  return {
    type: problemType(code),
    code,
    title: code,
    status: statuses[code],
    retryable: code === "POLICY_STORE_UNAVAILABLE",
    correlationId: randomUUID(),
  };
}

function failure(code: Refusal): CallToolResult {
  const body = problem(code);
  return { isError: true, content: [{ type: "text", text: body.code }], structuredContent: body };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clean(bytes: Buffer, token: string) {
  const result = scanExact(bytes, [token]);
  return result.ok && result.value.length === 0;
}

const maxOutputBytes = 1024 * 1024;

async function call(
  run: Admission,
  options: GatewayOptions,
  token: string,
  name: string,
  input: unknown,
): Promise<CallToolResult> {
  const { projectId } = run.assembly;
  const { handlers } = options;
  if (!validateToolInput(name, input, { projectId }).ok) return failure("invalid_request");
  if (!clean(Buffer.from(JSON.stringify(input)), token)) return failure("quarantined");

  async function dispatch() {
    switch (name) {
      case "get_work_context":
        if (handlers.get_work_context && validateGetWorkContextInput(input))
          return handlers.get_work_context(run, input);
        break;
      case "record_evidence":
        if (handlers.record_evidence && validateRecordEvidenceInput(input)) return handlers.record_evidence(run, input);
        break;
      case "pipeline_read":
        if (handlers.pipeline_read && validatePipelineReadInput(input)) return handlers.pipeline_read(run, input);
        break;
      case "evidence_read":
        if (handlers.evidence_read && validateEvidenceReadInput(input)) return handlers.evidence_read(run, input);
        break;
    }
    return err("access_denied" as const);
  }

  const result = await dispatch().catch(() => err("POLICY_STORE_UNAVAILABLE" as const));
  if (!result.ok) return failure(result.error);

  // Freeze the wire value before validation. A handler can still hold and mutate the original during the scan.
  const text = JSON.stringify(result.value);
  if (Buffer.byteLength(text) > maxOutputBytes) return failure("quarantined");
  const output: unknown = JSON.parse(text);
  if (!isObject(output) || !validateToolOutput(name, output, { projectId }).ok) return failure("quarantined");
  const bytes = Buffer.from(text);
  if (!clean(bytes, token)) return failure("quarantined");
  const scan = await options.scanner.scan(bytes);
  if (scan.ok !== true || scan.value.length !== 0) return failure("quarantined");
  return { content: [{ type: "text", text }], structuredContent: output };
}

export function toolsFor(run: Admission, options: GatewayOptions, token: string, message: unknown) {
  const available = definitions.filter(({ name }) => typeof options.handlers[name] === "function");
  const names = filterAuthorizedTools(run.assembly, run, options.catalogue, new Set(available.map(({ name }) => name)));
  if (!names.ok) return names;
  const tools = available.filter(({ name }) => names.value.includes(name));
  const server = new Server({ name: "factory", version: "1.0.0" }, { capabilities: { tools: {} } });
  const exchange = { server, listed: false };
  server.setRequestHandler("tools/list", () => {
    exchange.listed = true;
    return { tools };
  });
  server.setRequestHandler("tools/call", async ({ params }) => {
    if (!names.value.includes(params.name)) return failure("access_denied");
    // The SDK drops some keys (including __proto__) when decoding records. Validate the original object.
    if (!isObject(message) || !isObject(message.params)) return failure("invalid_request");
    const input = Object.hasOwn(message.params, "arguments") ? message.params.arguments : {};
    try {
      return await call(run, options, token, params.name, input);
    } catch {
      // A malformed result or a failed scan can throw with stored content in the message.
      return failure("quarantined");
    }
  });
  return ok(exchange);
}
