import { randomUUID } from "node:crypto";
import {
  type CheckpointInput,
  type CheckpointResult,
  type DelegateInput,
  type DeliveryPage,
  type Digest,
  type EvidenceAcceptance,
  type EvidenceReadInput,
  type EvidenceView,
  type Fence,
  type GetWorkContextInput,
  HTTP_STATUS,
  type LogicalTurn,
  type OwnToolInput,
  type OwnToolResult,
  type PipelineAskInput,
  type PipelineReadInput,
  problemType,
  type RecordEvidenceInput,
  type SessionAssembly,
  type StagedDelegation,
  type StagedQuestion,
  type ToolCatalogueEntry,
  validateCheckpointInput,
  validateContract,
  validateDelegateInput,
  validateEvidenceReadInput,
  validateGetWorkContextInput,
  validateOwnToolInput,
  validatePipelineAskInput,
  validatePipelineReadInput,
  validateRecordEvidenceInput,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { filterAuthorizedTools } from "@acharapakha/factory-domain/policy";
import { type ExactError, type ScanError, type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { type CallToolResult, Server } from "@modelcontextprotocol/server";
import { definitions } from "./definitions.ts";
import { defaults, expired, type Timeouts, within } from "./limits.ts";

export interface Admission {
  readonly assembly: Pick<
    SessionAssembly,
    "projectId" | "itemId" | "runId" | "attemptId" | "resolvedComponents" | "toolSchemaRefs"
  >;
  readonly fence: Fence;
  /** Captured before input scanning so a slow request cannot stage in a later turn. */
  readonly logicalTurn?: LogicalTurn;
  /** Read only on a checkpoint call, before scanning. */
  checkpointTurn?(): Promise<LogicalTurn | undefined>;
  readonly hardDeny: readonly string[];
}

type Refusal =
  | "IDEMPOTENCY_CONFLICT"
  | "invalid_request"
  | "access_denied"
  | "attempt_superseded"
  | "POLICY_STORE_UNAVAILABLE"
  | "stale_revision"
  | "cursor_expired"
  | "quarantined";
type Handler<I, O, E = Refusal> = (run: Admission, input: I, signal: AbortSignal) => Promise<Result<O, E>>;

const ownToolFailures = {
  unaccepted: ["access_denied", "The own tool is unknown or waiting for approval."],
  wrong_input: ["invalid_request", "The input does not match the own tool's schema."],
  command_failed: ["invalid_request", "The own tool command failed."],
  output_limit: ["quarantined", "The own tool printed more than 256 KiB."],
  deadline: ["tool_timeout", "The own tool exceeded its time limit."],
} as const;
type OwnToolFailure = keyof typeof ownToolFailures;

export interface GatewayOptions {
  /** Check the token's binding against the live fence and return the current policy on every request. */
  admit(
    tokenHash: Digest,
    signal: AbortSignal,
  ): Promise<Result<Admission, "invalid_token" | "access_denied" | "POLICY_STORE_UNAVAILABLE">>;
  readonly catalogue: readonly ToolCatalogueEntry[];
  /** Absolute limits in milliseconds for each stage of a request. */
  readonly timeouts?: Timeouts;
  readonly scanner: {
    scan(bytes: Uint8Array, signal: AbortSignal): ReturnType<Scanner["scan"]>;
  };
  /** Values that no call and no answer may contain, beside the call's own token. */
  readonly protectedValues: Parameters<typeof scanExact>[1];
  readonly handlers: {
    readonly checkpoint?: Handler<CheckpointInput, CheckpointResult>;
    readonly pipeline_ask?: Handler<PipelineAskInput, StagedQuestion>;
    readonly delegate?: Handler<DelegateInput, StagedDelegation>;
    readonly get_work_context?: Handler<GetWorkContextInput, WorkContext>;
    readonly record_evidence?: Handler<RecordEvidenceInput, EvidenceAcceptance>;
    readonly evidence_read?: Handler<EvidenceReadInput, EvidenceView>;
    readonly own_tool?: Handler<OwnToolInput, OwnToolResult, OwnToolFailure>;
    readonly pipeline_read?: Handler<PipelineReadInput, DeliveryPage>;
  };
  discovered?(fence: Fence): void;
}

export type GatewayConfig = GatewayOptions & { readonly timeouts: Required<Timeouts> };

// Authentication, discovery and timeout errors use the open bootstrap vocabulary.
const statuses = {
  ...HTTP_STATUS,
  invalid_token: 401,
  unknown_tool: 404,
  headers_timeout: 408,
  body_timeout: 408,
  admission_timeout: 504,
  tool_timeout: 504,
};

export function problem(code: keyof typeof statuses) {
  if (!Object.hasOwn(statuses, code)) code = "access_denied";
  return {
    type: problemType(code),
    code,
    title:
      code === "quarantined"
        ? "Remove credentials, key-like examples and repeated encoding. Try again with plain text."
        : code,
    status: statuses[code],
    retryable: code === "POLICY_STORE_UNAVAILABLE" || code === "scan_timeout",
    correlationId: randomUUID(),
  };
}

function failure(code: Refusal | "tool_timeout" | "scan_timeout", title?: string): CallToolResult {
  const body = { ...problem(code), ...(title && { title }) };
  return { isError: true, content: [{ type: "text", text: body.title }], structuredContent: body };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every text and name in a JSON value. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(texts);
  return isObject(value) ? Object.entries(value).flatMap(([name, inner]) => [name, ...texts(inner)]) : [];
}

/** JSON escapes quotes and line breaks. Check each decoded name and text alongside the wire form. */
function parts(value: unknown) {
  return [JSON.stringify(value), ...texts(value)];
}

function exact(input: readonly string[], protectedValues: GatewayOptions["protectedValues"], token?: string) {
  const values =
    token === undefined
      ? protectedValues
      : [token, digestBytes(Buffer.from(token)).slice("sha256:".length), ...protectedValues];
  // No encoded run crosses the NUL.
  return scanExact(Buffer.from(input.join("\0")), values);
}

export function clean(value: unknown, token: string, { protectedValues }: Pick<GatewayOptions, "protectedValues">) {
  const result = exact(parts(value), protectedValues, token);
  return result.ok && result.value.length === 0;
}

function scanRefusal(kind: ExactError["kind"] | ScanError["kind"]) {
  switch (kind) {
    case "input-too-large":
    case "decode-depth-exceeded":
    case "decode-budget-exceeded":
    case "report-too-large":
    case "too-many-findings":
      return "quarantined";
    default:
      return "POLICY_STORE_UNAVAILABLE";
  }
}

/** Shared by tool arguments, answers and public commands. No scanner details leave the check. */
export async function scanJson(
  value: unknown,
  { scanner, protectedValues, timeouts }: Pick<GatewayOptions, "scanner" | "protectedValues" | "timeouts">,
  { token, signal }: { token?: string; signal?: AbortSignal } = {},
): Promise<"clean" | "quarantined" | "scan_timeout" | "POLICY_STORE_UNAVAILABLE"> {
  try {
    const input = parts(value);
    const matched = exact(input, protectedValues, token);
    if (!matched.ok) return scanRefusal(matched.error.kind);
    if (matched.value.length) return "quarantined";
    if (signal?.aborted) return "scan_timeout";
    const bytes = Buffer.from(input.join("\n"));
    const scan = await within(timeouts?.scan ?? defaults.scan, (deadline) =>
      scanner.scan(bytes, signal ? AbortSignal.any([signal, deadline]) : deadline),
    );
    if (scan === expired || signal?.aborted || (!scan.ok && scan.error.kind === "timeout")) return "scan_timeout";
    if (!scan.ok) return scanRefusal(scan.error.kind);
    return scan.value.length ? "quarantined" : "clean";
  } catch {
    return "POLICY_STORE_UNAVAILABLE";
  }
}

/** A handler can return labels on the answer, a citation or a nested reference. */
function sensitive(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(sensitive);
  if (!isObject(value)) return false;
  return (isObject(value.labels) && value.labels.sensitive === true) || Object.values(value).some(sensitive);
}

const maxOutputBytes = 1024 * 1024;
// Leave time for the approval and file checks before the command's 60 second limit.
const ownToolTimeout = 65_000;

async function call(
  run: Admission,
  options: GatewayConfig,
  token: string,
  entry: ToolCatalogueEntry,
  input: unknown,
  requestSignal: AbortSignal,
): Promise<CallToolResult> {
  const { projectId } = run.assembly;
  const { handlers } = options;
  const ownTool = entry.name === "own_tool";
  if (!validateContract(entry.inputSchemaId, input, { projectId }).ok)
    return failure("invalid_request", ownTool ? ownToolFailures.wrong_input[1] : undefined);
  if (entry.name === "checkpoint" && !run.logicalTurn) {
    if (!run.checkpointTurn) return failure("invalid_request");
    const turn = await within(options.timeouts.admission, run.checkpointTurn).catch(() => null);
    if (turn === expired || turn === null) return failure("POLICY_STORE_UNAVAILABLE");
    if (!turn) return failure("invalid_request");
    run = { ...run, logicalTurn: turn };
  }
  const checked = await scanJson(input, options, { token, signal: requestSignal });
  if (checked !== "clean") return failure(checked);

  async function dispatch(signal: AbortSignal) {
    switch (entry.name) {
      case "checkpoint":
        if (handlers.checkpoint && validateCheckpointInput(input)) return handlers.checkpoint(run, input, signal);
        break;
      case "pipeline_ask":
        if (
          handlers.pipeline_ask &&
          validatePipelineAskInput(input) &&
          input.to.variant === "human" &&
          !input.refs &&
          !input.requestHandle &&
          input.options &&
          input.options.length >= 2 &&
          input.options.length <= 6 &&
          input.options.some((_, i) => input.recommendedOptionId === `o${i + 1}`)
        )
          return handlers.pipeline_ask(run, input, signal);
        break;
      case "delegate":
        if (handlers.delegate && validateDelegateInput(input)) return handlers.delegate(run, input, signal);
        break;
      case "get_work_context":
        if (handlers.get_work_context && validateGetWorkContextInput(input))
          return handlers.get_work_context(run, input, signal);
        break;
      case "record_evidence":
        if (handlers.record_evidence && validateRecordEvidenceInput(input))
          return handlers.record_evidence(run, input, signal);
        break;
      case "pipeline_read":
        if (handlers.pipeline_read && validatePipelineReadInput(input))
          return handlers.pipeline_read(run, input, signal);
        break;
      case "own_tool":
        if (handlers.own_tool && validateOwnToolInput(input))
          return handlers.own_tool(run, input, AbortSignal.any([signal, requestSignal]));
        break;
      case "evidence_read":
        if (handlers.evidence_read && validateEvidenceReadInput(input))
          return handlers.evidence_read(run, input, signal);
        break;
    }
    return err("access_denied" as const);
  }

  const result = await within(ownTool ? ownToolTimeout : options.timeouts.tool, dispatch).catch(() =>
    err("POLICY_STORE_UNAVAILABLE" as const),
  );
  if (result === expired) return failure("tool_timeout", ownTool ? ownToolFailures.deadline[1] : undefined);
  if (!result.ok) {
    const reason = result.error;
    switch (reason) {
      case "unaccepted":
      case "wrong_input":
      case "command_failed":
      case "output_limit":
      case "deadline": {
        const [code, title] = ownToolFailures[reason];
        return failure(code, title);
      }
      default:
        return failure(reason);
    }
  }

  // Freeze the wire value before validation. A handler can still hold and mutate the original during the scan.
  const text = JSON.stringify(result.value);
  if (Buffer.byteLength(text) > maxOutputBytes) return failure("quarantined");
  const output: unknown = JSON.parse(text);
  if (!isObject(output) || !validateContract(entry.outputSchemaId, output, { projectId }).ok)
    return failure("quarantined");
  if (sensitive(output)) return failure("access_denied");
  const scan = await scanJson(output, options, { token, signal: requestSignal });
  if (scan !== "clean") return failure(scan);
  return { content: [{ type: "text", text }], structuredContent: output };
}

export function toolsFor(run: Admission, options: GatewayConfig, token: string, message: unknown, signal: AbortSignal) {
  const available = definitions.filter(({ name }) => typeof options.handlers[name] === "function");
  const names = filterAuthorizedTools(run.assembly, run, options.catalogue, new Set(available.map(({ name }) => name)));
  if (!names.ok) return names;
  // MCP calls carry only a name. Reject an assembly that pins two versions of the same callable tool.
  const entries = new Map<string, ToolCatalogueEntry>();
  for (const component of run.assembly.resolvedComponents) {
    if (component.kind !== "tool" || !names.value.includes(component.family)) continue;
    const entry = options.catalogue.find((e) => e.name === component.family && e.version === component.version);
    if (!entry || entries.has(entry.name)) return err("unknown_tool" as const);
    entries.set(entry.name, entry);
  }
  const tools = available.filter(({ name }) => entries.has(name));
  const server = new Server({ name: "factory", version: "1.0.0" }, { capabilities: { tools: {} } });
  const exchange = { server, listed: false };
  server.setRequestHandler("tools/list", () => {
    exchange.listed = true;
    return { tools };
  });
  server.setRequestHandler("tools/call", async ({ params }) => {
    const entry = entries.get(params.name);
    if (!entry) return failure("access_denied");
    // The SDK drops some keys (including __proto__) when decoding records. Validate the original object.
    if (!isObject(message) || !isObject(message.params)) return failure("invalid_request");
    const input = Object.hasOwn(message.params, "arguments") ? message.params.arguments : {};
    try {
      return await call(run, options, token, entry, input, signal);
    } catch {
      // A malformed result or a failed scan can throw with stored content in the message.
      return failure("quarantined");
    }
  });
  return ok(exchange);
}
